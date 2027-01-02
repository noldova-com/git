/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, test } from "vitest";

import { CommandRun } from "../../src/models/command-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { CommandLog } from "../../src/services/command-log.ts";

describe("CommandLog", () => {
  const limits = new ProgramLimits(1_000, 1_000);

  test("logs each repository's commands apart, with when each started, how it ended and how long it took, keeping the last 200", () => {
    let now = Date.parse("2026-11-22T18:05:00.250Z");
    const log = new CommandLog(() => new Date(now), "r");

    const push = log.start("/work/a/.git", ["push", "origin", "main:refs/heads/main"]);
    now += 840;
    push(0);
    log.start("/work/b/.git", ["fetch"])(null);
    for (let index = 0; index < 200; index++)
      log.start("/work/c/.git", ["add", String(index)])(0);

    assert.deepEqual(log.read("/work/a/.git").toJson(), {
      commands: [{ id: "r-1", at: "2026-11-22T18:05:00Z", line: "git push origin main:refs/heads/main", exitCode: 0, milliseconds: 840 }]
    });
    assert.deepEqual(log.read("/work/b/.git").commands.map(t => [t.line, t.exitCode]), [["git fetch", null]]);
    assert.deepEqual([log.read("/work/c/.git").commands.length, log.read("/work/c/.git").commands[0]?.line, log.read("/work/none/.git").commands], [200, "git add 0", []]);
  });

  test("keeps what a failed command printed apart from the log, until the log lets go of the command", () => {
    const log = new CommandLog();
    const id = log.start("/work/a/.git", ["push"])(1);
    const other = log.start("/work/b/.git", ["fetch"])(1);
    assert.equal(log.readOutput(id), null);

    log.keepOutput(id, "fatal: no");
    log.keepOutput("gone", "fatal: gone");
    assert.deepEqual([log.readOutput(id)?.output, log.readOutput(id)?.command.hasOutput, log.readOutput(other), log.readOutput("gone")], ["fatal: no", true, null, null]);
    assert.ok(!JSON.stringify(log.read("/work/a/.git").toJson()).includes("fatal"));
    for (let index = 0; index < 200; index++)
      log.start("/work/a/.git", ["add", String(index)])(0);
    assert.equal(log.readOutput(id), null);
  });

  test("gives another runtime's commands other ids", () => {
    assert.notEqual(new CommandLog().start("/work/a/.git", ["push"])(1), new CommandLog().start("/work/a/.git", ["push"])(1));
  });

  test("keeps the last 200 failures without a repository, in no repository's log", () => {
    const log = new CommandLog();
    const clone = ProgramRun.newGit(new GitArguments(["clone"]), "/", limits, null);
    const ids = Array.from({ length: 201 }, (_, index) => log.addFailed(null, "git clone", new CommandRun(clone, new Date(0), 0, null), `fatal: ${index}`));

    assert.deepEqual([log.readOutput(ids[0] ?? "")?.output, log.readOutput(ids[1] ?? "")?.output, log.readOutput(ids[200] ?? "")?.output], [undefined, "fatal: 1", "fatal: 200"]);
    assert.deepEqual(log.readOutput(ids[200] ?? "")?.command.exitCode, null);
  });

  test("gives each failed run an id of its own, also when a later read fails in the same way", () => {
    const log = new CommandLog(undefined, "r");
    const failAt = (at: number, milliseconds: number, exitCode: number, output: string = "fatal: no"): string =>
      log.addFailed("/work/a/.git", "git log", new CommandRun(ProgramRun.readGit(new GitArguments(["log"]), "/work/a", limits), new Date(at), milliseconds, exitCode), output);

    const ids = [failAt(5_000, 7, 128), failAt(9_000, 3, 1), failAt(9_000, 3, 1, "fatal: other")];

    assert.deepEqual(ids, ["r-1", "r-2", "r-3"]);
    assert.deepEqual(log.read("/work/a/.git").commands.map(t => [t.id, t.at, t.milliseconds, t.exitCode]),
      [["r-1", "1970-01-01T00:00:05Z", 7, 128], ["r-2", "1970-01-01T00:00:09Z", 3, 1], ["r-3", "1970-01-01T00:00:09Z", 3, 1]]);
    assert.deepEqual(ids.map(t => log.readOutput(t)?.command), log.read("/work/a/.git").commands);
    assert.deepEqual(ids.map(t => log.readOutput(t)?.output), ["fatal: no", "fatal: no", "fatal: other"]);
  });

  test("lets a read that fails again in the same way take its earlier time's place in a full log, and pushes out the oldest command for any other", () => {
    const log = new CommandLog(undefined, "r");
    const failLog = (output: string): string =>
      log.addFailed("/work/a/.git", "git log", new CommandRun(ProgramRun.readGit(new GitArguments(["log"]), "/work/a", limits), new Date(0), 0, 128), output);
    const idsIn = (): readonly string[] => log.read("/work/a/.git").commands.map(t => t.id);
    for (let index = 1; index < 200; index++)
      log.start("/work/a/.git", ["add", `${index}.txt`])(0);
    failLog("fatal: no");

    failLog("fatal: no");
    const repeated = idsIn();
    failLog("fatal: other");

    assert.deepEqual([repeated.length, repeated[0], repeated.slice(-2)], [200, "r-1", ["r-199", "r-201"]]);
    assert.deepEqual([idsIn().length, idsIn()[0], idsIn().slice(-2)], [200, "r-2", ["r-201", "r-202"]]);
  });

  test("takes a clock that moves back as no time", () => {
    let now = Date.parse("2026-11-22T18:05:00Z");
    const log = new CommandLog(() => new Date(now));
    const finish = log.start("/work/a/.git", ["fetch"]);
    now -= 5_000;
    finish(0);

    assert.equal(log.read("/work/a/.git").commands[0]?.milliseconds, 0);
  });

  test("writes the line as the person could type it: without the module's settings or end-of-options, quoting where needed, with no URL secret or control character", () => {
    assert.deepEqual([
      CommandLog.lineOf(["-c", "core.fsmonitor=false", "-c", "filter.lfs.clean=", "push", "origin", "--end-of-options", "a:refs/heads/a"]),
      CommandLog.lineOf(["commit", "--message=Fix the \"graph\" view", "--", "a b.txt", ""]),
      CommandLog.lineOf(["push", "https://name:secret@host.example/team/repo.git", "main"]),
      CommandLog.lineOf(["commit", "--message=First\n\nBody"]),
      CommandLog.lineOf(["fetch", "https://host.example/repo.git?key=made-up", `ghp_${"a1".repeat(18)}`, "a\u202eb"])
    ], [
      "git push origin a:refs/heads/a",
      "git commit \"--message=Fix the \\\"graph\\\" view\" -- \"a b.txt\" \"\"",
      "git push https://host.example/team/repo.git main",
      "git commit \"--message=First��Body\"",
      "git fetch https://host.example/repo.git (hidden) ab"
    ]);
  });

  test("cuts a line past 1000 characters to 999 and an ellipsis", () => {
    const line = CommandLog.lineOf(["commit", `--message=${"a".repeat(2_000)}`]);

    assert.deepEqual([line.length, line.endsWith("a…")], [1000, true]);
  });
});
