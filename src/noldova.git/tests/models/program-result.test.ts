/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ProcessExit } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { CommandRun } from "../../src/models/command-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";

describe("ProgramResult", () => {
  test("keeps the exit, the output, the errors and whether the output was cut", () => {
    const exit = new ProcessExit(1, null);
    const result = new ProgramResult(exit, Buffer.from("out"), Buffer.from("err"), false);

    assert.equal(result.exit, exit);
    assert.equal(result.output.toString(), "out");
    assert.equal(result.errors.toString(), "err");
    assert.equal(result.isTruncated, false);
  });

  test.each([
    ["out", "err", false, "out\nerr"],
    ["out\n", "err", false, "out\nerr"],
    ["", "err", false, "err"],
    ["one\ntw", "err", true, "one\n… (cut)\nerr"]
  ])("prints the output and then the errors, each on lines of its own: %j, %j, %s", (output, errors, isTruncated, expected) => {
    assert.equal(new ProgramResult(new ProcessExit(1, null), Buffer.from(output), Buffer.from(errors), isTruncated).printed, expected);
  });

  test("gives a failure its errors, or a text taken from it, with its run and what the person reads of it, and no run when no command ran", () => {
    const run = new CommandRun(ProgramRun.readGit(new GitArguments(["log"]), "/work", new ProgramLimits(1_000, 1_000)), new Date(0), 0, 1);
    const resultOf = (of: CommandRun | null): ProgramResult => new ProgramResult(new ProcessExit(1, null), Buffer.from("out"), Buffer.from("err"), false, of);
    const texts = [resultOf(run).errorText, resultOf(run).toText("part"), resultOf(run).toText("part", "more"), resultOf(null).errorText];

    assert.deepEqual(texts.map(t => [t.text, t.source, t.runs.map(u => [u.run, u.text])]), [
      ["err", UntrustedSource.Repository, [[run, "err"]]], ["part", UntrustedSource.Repository, [[run, "part"]]],
      ["part", UntrustedSource.Repository, [[run, "more"]]], ["err", UntrustedSource.Repository, []]
    ]);
  });

  test("names its run's entry in the command log, and nothing when no command ran", () => {
    const result = new ProgramResult(new ProcessExit(1, null), Buffer.from("out"), Buffer.from("err"), true, new CommandRun(ProgramRun.readGit(new GitArguments(["log"]), "/work", new ProgramLimits(1_000, 1_000)), new Date(0), 0, 1));
    const logged = result.loggedAs("r-1");

    assert.deepEqual([logged.run?.id, logged.exit, logged.output, logged.errors, logged.isTruncated], ["r-1", result.exit, result.output, result.errors, true]);
    assert.equal(new ProgramResult(result.exit, result.output, result.errors, false).loggedAs("r-1").run, null);
  });
});
