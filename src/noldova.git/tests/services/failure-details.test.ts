/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { type GitCommandOutput, GitFailure, GitNames } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import type { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { CommandLog } from "../../src/services/command-log.ts";
import { FailureRecorder } from "../../src/services/failure-recorder.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { OperationWriter } from "../../src/services/operation.writer.ts";
import { PushWriter } from "../../src/services/push.writer.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SessionBranches } from "../../src/services/session-branches.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

class PushedRunner extends ScriptedRunnerFixture {
  public pushedAsync: () => Promise<void> = () => Promise.resolve();

  public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
    const result = await super.runAsync(run);
    if (run.arguments[0] === "push")
      await this.pushedAsync();
    return result;
  }
}

class FailedWrite {
  public readonly failure: GitFailure;
  public readonly details: GitCommandOutput | null;
  public readonly agentText: string | null;

  public constructor(failure: GitFailure, details: GitCommandOutput | null, agentText: string | null) {
    this.failure = failure;
    this.details = details;
    this.agentText = agentText;
  }
}

describe("The details of a failed write", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  let remote: string;
  let runner: PushedRunner;
  let commands: CommandLog;
  let failures: FailureRecorder;
  let hooks: HooksReader;
  const cleanUps: CleanUps = new CleanUps();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    remote = path.join(repository.root, "remote.git");
    await repository.runGitAsync(["clone", "--quiet", "--bare", repository.folder, remote]);
    await repository.runGitAsync(["remote", "add", "origin", remote]);
    await repository.runGitAsync(["switch", "--quiet", "--create", "feature"]);
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    commands = new CommandLog();
    runner = new PushedRunner(supervisor.context, commands);
    failures = new FailureRecorder(commands);
    hooks = new HooksReader(runner, AppDatabases.none);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const failAsync = async (write: IGitWrite): Promise<FailedWrite> => {
    const folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    const status = await new StatusReader(runner, AppDatabases.none).readAsync(folders);
    let agentText: string | null = null;
    const error: unknown = await failures.answerAsync(write.method, () => failures.recordAsync(folders.commonGitFolder, async () => {
      try {
        await write.runAsync(folders, status);
      } catch (failure) {
        agentText = Object.isObject(failure) && "output" in failure && Object.isObject(failure.output) && "text" in failure.output ? String(failure.output.text) : null;
        throw failure;
      }
    })).then(() => null, (reason: unknown) => reason);
    assert.ok(error instanceof MethodFailureException);
    const failure = GitFailure.fromJson(error.failure.details);
    return new FailedWrite(failure, commands.readOutput(failure.commandId ?? ""), agentText);
  };
  const upstreamKept = "The push went through, but the branch's upstream couldn't be set.";

  test("are git's own words of the read that failed once a push went through, and never an agent's", async () => {
    runner.pushedAsync = () => {
      runner.failing = "--local -z --get-regexp";
      runner.failingCode = 128;
      runner.failingErrors = "fatal: bad config line 3 in file .git/config\n";
      return Promise.resolve();
    };

    const { failure, details } = await failAsync(new PushWriter(runner, hooks, new SessionBranches()));

    assert.equal(failure.message, upstreamKept);
    assert.deepEqual([details?.command.line, details?.command.exitCode, details?.output], ["git config", 128, "fatal: bad config line 3 in file .git/config\n"]);
  });

  test("are none once a push went through and the branch got another upstream meanwhile, as no command of git failed", async () => {
    runner.pushedAsync = async () => void await repository.runGitAsync(["config", "branch.feature.remote", "elsewhere"]);

    const { failure, details } = await failAsync(new PushWriter(runner, hooks, new SessionBranches()));

    assert.deepEqual([failure.message, failure.commandId, details, commands.read(repository.gitFolder).commands.filter(t => t.hasOutput)], [upstreamKept, null, null, []]);
  });

  test("name the ref the remote refused, and why, from a real push", async () => {
    const hook = path.join(remote, "hooks", "pre-receive");
    await mkdir(path.dirname(hook), { recursive: true });
    await writeFile(hook, "#!/bin/sh\nexit 1\n");
    await chmod(hook, 0o755);

    const { failure, details, agentText } = await failAsync(new PushWriter(runner, hooks, new SessionBranches()));

    assert.equal(failure.message, "The remote refused the push.");
    assert.match(details?.command.line ?? "", /^git push /v);
    assert.match(details?.output ?? "", /^!\t.*refs\/heads\/feature\t\[remote rejected\] \(pre-receive hook declined\)$/mv);
    assert.match(details?.output ?? "", /^error: failed to push some refs /mv);
    assert.doesNotMatch(agentText ?? "", /pre-receive/v);
  });

  test.each([
    [GitNames.pushMethod, null, "error: failed to push some refs\n"], [GitNames.pushMethod, null, ""],
    [GitNames.forcePushMethod, "1".repeat(40), "error: failed to push some refs\n"], [GitNames.forcePushMethod, "1".repeat(40), ""]
  ])("keep why the remote refused a ref for %s (lease %s), whatever git prints as its errors: %j", async (method, expected, errors) => {
    runner.failing = "push --porcelain";
    runner.failingOutput = "To https://person:made-up@host/r\n=\tHEAD:refs/heads/same\t[up to date]\n!\tHEAD:refs/heads/feature\t[remote rejected] (protected branch)\nDone\n";
    runner.failingErrors = errors;

    const write = new PushWriter(runner, hooks, new SessionBranches(), expected);
    const { details, agentText } = await failAsync(write);

    assert.equal(write.method, method);
    assert.deepEqual([details?.output, agentText], [`!\tHEAD:refs/heads/feature\t[remote rejected] (protected branch)\n${errors}`, errors]);
  });

  test("keep the lines of the leftover markers with the check that found them", async () => {
    await repository.writeAsync("a.txt", "feature\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Feature"]);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.writeAsync("a.txt", "main\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
    await repository.runGitAsync(["merge", "--quiet", "feature"]).catch(() => "");
    await repository.runGitAsync(["add", "a.txt"]);

    const { failure, details } = await failAsync(new OperationWriter(runner, hooks, GitNames.continueOperationMethod));

    assert.equal(failure.message, "A file still has conflict markers. Remove them, then continue.");
    assert.deepEqual([details?.command.line, details?.command.exitCode], ["git diff", 2]);
    assert.match(details?.output ?? "", /^a\.txt:1: leftover conflict marker\na\.txt:3: leftover conflict marker\na\.txt:5: leftover conflict marker$/v);
    assert.deepEqual(commands.read(repository.gitFolder).commands.map(t => t.line), ["git diff"]);
  });
});
