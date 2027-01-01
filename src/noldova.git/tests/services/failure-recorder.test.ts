/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import "@noldova/context.core";
import { MethodFailureException, ProcessExit } from "@noldova/desktop.runtime";
import { GitFailure, GitNames, UntrustedSource } from "@noldova/git.protocol";
import { describe, test } from "vitest";

import { ContinueMarkersLeftException } from "../../src/exceptions/continue-markers-left.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { FailedRun } from "../../src/models/failed-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { CommandLog } from "../../src/services/command-log.ts";
import { FailedRuns } from "../../src/services/failed-runs.ts";
import { FailureRecorder } from "../../src/services/failure-recorder.ts";

describe("FailureRecorder", () => {
  const folder = "/work/.git";
  const limits = new ProgramLimits(1_000, 1_000);
  const setUp = (): { readonly commands: CommandLog; readonly failures: FailureRecorder } => {
    const commands = new CommandLog(() => new Date(0), "r");
    return { commands, failures: new FailureRecorder(commands) };
  };
  const errorOf = (text: string, command: string = "push"): GitFailedException => new GitFailedException(command, { text, source: UntrustedSource.Repository });
  const fail = (run: ProgramRun, errors: string): void =>
    FailedRuns.add(new FailedRun(run, new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from(errors), false), new Date(0), 7));
  const write = (...values: readonly string[]): ProgramRun => ProgramRun.writeGit(new GitArguments(values), "/work", folder, folder, limits);
  const read = (...values: readonly string[]): ProgramRun => ProgramRun.readGit(new GitArguments(values), "/work", limits);
  const failureOfAsync = async (answer: Promise<unknown>): Promise<GitFailure> => {
    const error: unknown = await answer.then(() => null, (reason: unknown) => reason);
    assert.ok(error instanceof MethodFailureException);
    assert.equal(error.failure.message, error.failure.details?.["message"]);
    return GitFailure.fromJson(error.failure.details);
  };

  test("answers what the work does", async () => {
    assert.equal(await setUp().failures.answerAsync(GitNames.statusMethod, async () => 7), 7);
  });

  test("tells a failed write in the person's words with the very command that failed, whose cleaned output the log keeps", async () => {
    const { commands, failures } = setUp();
    const pushAsync = async (text: string): Promise<GitFailure> => await failureOfAsync(failures.answerAsync(GitNames.pushMethod, () => failures.recordAsync(folder, async () => {
      const run = write("push", "origin");
      const finish = commands.start(folder, run.arguments);
      await Promise.resolve();
      fail(run, text);
      FailedRuns.setLogged(run, finish(128));
      await Promise.resolve();
      throw errorOf(text);
    })));

    const [first, second] = await Promise.all([pushAsync("fatal: 'https://person:made-up@host/r?key=made-up'"), pushAsync("fatal: two")]);

    assert.deepEqual([first.message, second.message], ["The push failed.", "The push failed."]);
    assert.ok(!Object.isNull(first.commandId) && !Object.isNull(second.commandId) && first.commandId !== second.commandId);
    assert.deepEqual([first, second].map(t => commands.readOutput(t.commandId ?? "")?.output), ["fatal: 'https://host/r'", "fatal: two"]);
    assert.ok(!JSON.stringify([first.toJson(), commands.read(folder).toJson(), commands.readOutput(first.commandId)?.toJson()]).includes("made-up"));
  });

  test("logs a read only once it failed, by its command alone, and the same failure again under its one entry", async () => {
    const { commands, failures } = setUp();
    const readAsync = async (text: string): Promise<GitFailure> => await failureOfAsync(failures.answerAsync(GitNames.graphMethod, () => failures.recordAsync(folder, async () => {
      fail(read("--literal-pathspecs", "log", "--grep=made-up"), text);
      throw errorOf(text, "log");
    })));
    await failures.recordAsync(folder, async () => fail(read("config", "--get", "x"), "a normal answer"));

    const ids = [(await readAsync("fatal: one")).commandId, (await readAsync("fatal: one")).commandId, (await readAsync("fatal: two")).commandId];

    assert.equal(ids[0], ids[1]);
    assert.notEqual(ids[0], ids[2]);
    assert.deepEqual(commands.read(folder).commands.map(t => [t.id, t.line, t.exitCode, t.milliseconds, t.hasOutput]),
      [[ids[1], "git log", 128, 7, true], [ids[2], "git log", 128, 7, true]]);
    assert.equal((await readAsync("fatal: one")).message, "Git couldn't read the repository.");
  });

  test("keeps a failure that two requests share under one command", async () => {
    const { commands, failures } = setUp();
    const shared = failures.recordAsync(folder, async () => {
      fail(read("log"), "fatal: no");
      throw errorOf("fatal: no", "log");
    });
    const answers = await Promise.all([1, 2].map(() => failureOfAsync(failures.answerAsync(GitNames.logMethod, () => shared))));

    assert.equal(answers[0]?.commandId, answers[1]?.commandId);
    assert.equal(commands.read(folder).commands.length, 1);
  });

  test("keeps a failed clone, by its command line, for its failure alone, in no repository's log", async () => {
    const { commands, failures } = setUp();
    const clone = ProgramRun.newGit(new GitArguments(["clone", "--end-of-options", "https://person:made-up@host/r", "/work/r"]), "/", limits, null);
    const cloneAsync = async (): Promise<GitFailure> => await failureOfAsync(failures.answerAsync(GitNames.cloneMethod, async () => {
      fail(clone, "Cloning…\rfatal: no");
      throw errorOf("fatal: no", "clone");
    }));

    const ids = [(await cloneAsync()).commandId, (await cloneAsync()).commandId];

    assert.notEqual(ids[0], ids[1]);
    assert.deepEqual(ids.map(t => commands.readOutput(t ?? "")?.command.line), ["git clone https://host/r /work/r", "git clone https://host/r /work/r"]);
    assert.deepEqual(commands.read(folder).commands, []);
  });

  test("keeps a text that no failed run printed under the command the failure names, or git alone", async () => {
    const { commands, failures } = setUp();
    const lineOfAsync = async (error: Error): Promise<string | undefined> =>
      commands.readOutput((await failureOfAsync(failures.answerAsync(GitNames.statusMethod, async () => { throw error; }))).commandId ?? "")?.command.line;

    assert.deepEqual([await lineOfAsync(errorOf("no", "config --get made-up")), await lineOfAsync(new ContinueMarkersLeftException({ text: "a.txt", source: UntrustedSource.Repository }))],
      ["git config", "git"]);
  });

  test("names no command when git printed nothing or the failure has no output, and passes any other error on as it is", async () => {
    const { commands, failures } = setUp();
    const other = new Error("Something else.");

    for (const error of [errorOf(" \n"), new IndexLockedException()])
      assert.equal((await failureOfAsync(failures.answerAsync(GitNames.pushMethod, () => failures.recordAsync(folder, async () => { throw error; })))).commandId, null);
    await assert.rejects(failures.answerAsync(GitNames.pushMethod, async () => { throw other; }), t => t === other);
    assert.deepEqual(commands.read(folder).commands, []);
  });

  test("cuts what it keeps to 16000 characters, the note counted in, once it is clean", async () => {
    const { commands, failures } = setUp();
    const failure = await failureOfAsync(failures.answerAsync(GitNames.pushMethod, async () => { throw errorOf(`${"x".repeat(15_980)} https://person:made-up@host/r ${"y".repeat(100)}`); }));
    const output = commands.readOutput(failure.commandId ?? "")?.output ?? "";

    assert.deepEqual([output.length, output.endsWith("\n… (cut)"), output.includes("made"), output.includes("person")], [16_000, true, false, false]);
  });
});
