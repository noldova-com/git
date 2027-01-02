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

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { UndoSettingsKeptException } from "../../src/exceptions/undo-settings-kept.exception.ts";
import { CommandRun } from "../../src/models/command-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { UntrustedText } from "../../src/models/untrusted-text.ts";
import { CommandLog } from "../../src/services/command-log.ts";
import { FailureRecorder } from "../../src/services/failure-recorder.ts";

describe("FailureRecorder", () => {
  const folder = "/work/.git";
  const limits = new ProgramLimits(1_000, 1_000);
  const setUp = (): { readonly commands: CommandLog; readonly failures: FailureRecorder } => {
    const commands = new CommandLog(() => new Date(0), "r");
    return { commands, failures: new FailureRecorder(commands) };
  };
  const textOf = (run: ProgramRun, errors: string, id: string | null = null): UntrustedText =>
    new ProgramResult(new ProcessExit(128, null), Buffer.alloc(0), Buffer.from(errors), false, new CommandRun(run, new Date(0), 7, 128, id)).errorText;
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
      throw new GitFailedException("push", textOf(run, text, finish(128)));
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
      throw new GitFailedException("log", textOf(read("--literal-pathspecs", "log", "--grep=made-up"), text));
    })));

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
      throw new GitFailedException("log", textOf(read("log"), "fatal: no"));
    });
    const answers = await Promise.all([1, 2].map(() => failureOfAsync(failures.answerAsync(GitNames.logMethod, () => shared))));

    assert.equal(answers[0]?.commandId, answers[1]?.commandId);
    assert.equal(commands.read(folder).commands.length, 1);
  });

  test("keeps a failed clone, by its command line, for its failure alone, in no repository's log", async () => {
    const { commands, failures } = setUp();
    const clone = ProgramRun.newGit(new GitArguments(["clone", "--end-of-options", "https://person:made-up@host/r", "/work/r"]), "/", limits, null);
    const cloneAsync = async (): Promise<GitFailure> => await failureOfAsync(failures.answerAsync(GitNames.cloneMethod, async () => {
      throw new GitFailedException("clone", textOf(clone, "fatal: no"));
    }));

    const ids = [(await cloneAsync()).commandId, (await cloneAsync()).commandId];

    assert.notEqual(ids[0], ids[1]);
    assert.deepEqual(ids.map(t => commands.readOutput(t ?? "")?.command.line), ["git clone https://host/r /work/r", "git clone https://host/r /work/r"]);
    assert.deepEqual(commands.read(folder).commands, []);
  });

  test("keeps what each of several failed commands printed under its own row, and leads to the first that printed something", async () => {
    const { commands, failures } = setUp();
    const printed = ["", "error: one", "error: two"].map((t, index) => {
      const run = write("config", "--remove-section", `branch.${index}`);
      return textOf(run, t, commands.start(folder, run.arguments)(128));
    });

    const failure = await failureOfAsync(failures.answerAsync(GitNames.undoMethod, () => failures.recordAsync(folder, async () => {
      throw new UndoSettingsKeptException(["0", "1", "2"], UntrustedText.join(printed));
    })));

    assert.deepEqual(commands.read(folder).commands.map(t => [t.line, t.exitCode, commands.readOutput(t.id)?.output]), [
      ["git config --remove-section branch.0", 128, undefined], ["git config --remove-section branch.1", 128, "error: one"], ["git config --remove-section branch.2", 128, "error: two"]
    ]);
    assert.equal(failure.commandId, commands.read(folder).commands[1]?.id);
  });

  test("names no command when git printed nothing, no command of git printed the text or the failure has no output, and passes any other error on as it is", async () => {
    const { commands, failures } = setUp();
    const other = new Error("Something else.");

    for (const error of [new GitFailedException("push", textOf(write("push"), " \n")), new GitFailedException("push", { text: "no", source: UntrustedSource.Repository }), new IndexLockedException()])
      assert.equal((await failureOfAsync(failures.answerAsync(GitNames.pushMethod, () => failures.recordAsync(folder, async () => { throw error; })))).commandId, null);
    await assert.rejects(failures.answerAsync(GitNames.pushMethod, async () => { throw other; }), t => t === other);
    assert.deepEqual(commands.read(folder).commands, []);
  });

  test("cuts what it keeps to 16000 characters, the note counted in, once it is clean", async () => {
    const { commands, failures } = setUp();
    const failure = await failureOfAsync(failures.answerAsync(GitNames.pushMethod, async () => {
      throw new GitFailedException("push", textOf(write("push"), `${"x".repeat(15_980)} https://person:made-up@host/r ${"y".repeat(100)}`));
    }));
    const output = commands.readOutput(failure.commandId ?? "")?.output ?? "";

    assert.deepEqual([output.length, output.endsWith("\n… (cut)"), output.includes("made"), output.includes("person")], [16_000, true, false, false]);
  });
});
