/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, GitCode, UntrustedSource } from "@noldova/git.protocol";

import { GitTooOldException } from "../../src/exceptions/git-too-old.exception.ts";
import { GitVersion } from "../../src/models/git-version.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

class VersionCase {
  public readonly output: string;
  public readonly refused: string | undefined;

  public constructor(output: string, refused: string | undefined) {
    this.output = output;
    this.refused = refused;
  }
}

describe("GitVersionReader", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ScriptedRunnerFixture(supervisor.context);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("accepts git 2.39 and later, and refuses an older or unreadable version, naming the version as the protocol carries it", async () => {
    const cases = [
      ["git version 2.39.0", undefined],
      ["git version 2.47.1.windows.2\n", undefined],
      ["git version 3.0", undefined],
      ["git version 2.38.5", "2.38.5"],
      ["git version 1.99.0", "1.99.0"],
      ["git version 2.34.1\n", "2.34.1"],
      ["git version 2.30.1 (Apple Git-130)", "2.30.1"],
      ["git version 2.30.1.a.b.c.d", null],
      ["git version 2.30-rc1", null],
      ["version 2.40", null]
    ] as const;
    const answers: (string | null | undefined)[] = [];

    for (const [output] of cases) {
      runner.answering = ["version", output];
      answers.push(await new GitVersionReader(runner).requireAsync(repository.folder).then(() => undefined, (error: unknown) => {
        assert.ok(error instanceof GitTooOldException);
        return error.gitVersion;
      }));
    }

    assert.deepEqual(answers, cases.map(([, version]) => version));
  });

  test("refuses a clone on each git CVE-2024-32004 affects, naming its version and the version to install, and accepts each fixed release", async () => {
    const cases = [
      new VersionCase("git version 2.39.0\n", "2.39.0"),
      new VersionCase("git version 2.39.3 (Apple Git-146)", "2.39.3"),
      new VersionCase("git version 2.40.1", "2.40.1"),
      new VersionCase("git version 2.41.0.windows.1", "2.41.0.windows.1"),
      new VersionCase("git version 2.42.1", "2.42.1"),
      new VersionCase("git version 2.43.3", "2.43.3"),
      new VersionCase("git version 2.44.0", "2.44.0"),
      new VersionCase("git version 2.45.0.rc1", "2.45.0.rc1"),
      new VersionCase("git version 2.45", "2.45"),
      new VersionCase("git version 2.39.4", undefined),
      new VersionCase("git version 2.39.5 (Apple Git-154)", undefined),
      new VersionCase("git version 2.40.2", undefined),
      new VersionCase("git version 2.41.1", undefined),
      new VersionCase("git version 2.42.2", undefined),
      new VersionCase("git version 2.43.4", undefined),
      new VersionCase("git version 2.44.1", undefined),
      new VersionCase("git version 2.45.1", undefined),
      new VersionCase("git version 2.46.0.windows.1", undefined),
      new VersionCase("git version 3.0.0", undefined)
    ];
    const answers: (string | null | undefined)[] = [];
    const commands: string[] = [];
    runner.starting = command => commands.push(command);
    const reader = new GitVersionReader(runner);

    for (const { output } of cases) {
      runner.answering = ["version", output];
      answers.push(await reader.requireCloneSafeAsync(repository.folder).then(() => undefined, (error: unknown) => {
        assert.ok(error instanceof GitTooOldException);
        assert.deepEqual([error.code, error.gitCode], [FailureCode.Git, GitCode.GitTooOld]);
        assert.equal(error.message, `Git ${String(error.gitVersion)} can run code from a repository it clones (CVE-2024-32004), so Clone doesn't run it. Install Git 2.45.1 or later, then clone again.`);
        return error.gitVersion;
      }));
    }

    assert.deepEqual([answers, commands.length], [cases.map(t => t.refused), cases.length]);
  });

  test("reads git's version again for each clone, so a git installed after a refusal clones, and the other questions use that answer", async () => {
    const commands: string[] = [];
    runner.starting = command => commands.push(command);
    const reader = new GitVersionReader(runner);
    runner.answering = ["version", "git version 2.39.3\n"];
    await assert.rejects(reader.requireCloneSafeAsync(repository.folder), { name: "GitTooOldException", gitVersion: "2.39.3" });

    runner.answering = ["version", "git version 2.45.1\n"];
    await reader.requireCloneSafeAsync(repository.folder);

    assert.deepEqual([await reader.atLeastAsync(repository.folder, new GitVersion(2, 45)), commands], [true, ["version", "version"]]);
  });

  test("refuses a clone on a git older than the module takes as too old, and says so when an affected git names no version it can read", async () => {
    runner.answering = ["version", "git version 2.38.5\n"];
    await assert.rejects(new GitVersionReader(runner).requireCloneSafeAsync(repository.folder), {
      name: "GitTooOldException", gitCode: GitCode.GitTooOld, gitVersion: "2.38.5", message: "The Git module needs git 2.39 or later."
    });

    runner.answering = ["version", "git version 2.39.1.a.b.c.d\n"];
    await assert.rejects(new GitVersionReader(runner).requireCloneSafeAsync(repository.folder), {
      name: "GitTooOldException", gitCode: GitCode.GitTooOld, gitVersion: null,
      message: "This Git can run code from a repository it clones (CVE-2024-32004), so Clone doesn't run it. Install Git 2.45.1 or later, then clone again."
    });
  });

  test("says whether git is at least a given version, reading it once for every question", async () => {
    const commands: string[] = [];
    runner.starting = command => commands.push(command);
    runner.answering = ["version", "git version 2.40.1\n"];
    const reader = new GitVersionReader(runner);

    assert.deepEqual([
      await reader.atLeastAsync(repository.folder, new GitVersion(2, 40)),
      await reader.atLeastAsync(repository.folder, new GitVersion(2, 41)),
      await reader.atLeastAsync(repository.folder, new GitVersion(3, 0)),
      await reader.atLeastAsync(repository.folder, new GitVersion(1, 99))
    ], [true, false, false, true]);
    await reader.requireAsync(repository.folder);
    assert.deepEqual(commands, ["version"]);
  });

  test("runs the real git, which is new enough", async () => {
    await new GitVersionReader(new ProgramRunner(supervisor.context)).requireAsync(repository.folder);

    assert.deepEqual(supervisor.requests.map(t => t.arguments.at(-1)), ["version"]);
  });

  test("fails with the version of a git that is too old", async () => {
    runner.answering = ["version", "git version 2.34.1\n"];

    await assert.rejects(new GitVersionReader(runner).requireAsync(repository.folder), {
      name: "GitTooOldException",
      code: FailureCode.Git,
      gitCode: GitCode.GitTooOld,
      gitVersion: "2.34.1"
    });
  });

  test("fails with git's output when git version fails, and runs it once while it passes, and again after it failed", async () => {
    const reader = new GitVersionReader(runner);
    const commands: string[] = [];
    runner.starting = command => commands.push(command);
    runner.failing = "version";

    await assert.rejects(reader.requireAsync(repository.folder), {
      name: "GitFailedException",
      code: FailureCode.Unavailable,
      gitCode: null,
      command: "version",
      message: "git version failed; its output comes with the failure as untrusted text.",
      output: { text: "scripted failure\n", source: UntrustedSource.Repository }
    });
    runner.failing = null;
    await reader.requireAsync(repository.folder);
    await reader.requireAsync(repository.folder);

    assert.deepEqual(commands, ["version", "version"]);
  });
});
