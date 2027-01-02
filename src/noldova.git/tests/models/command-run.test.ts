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

describe("CommandRun", () => {
  const limits = new ProgramLimits(1_000, 1_000);

  test("says how the run went, and keeps all of it once the command log named it", () => {
    const run = new CommandRun(ProgramRun.writeGit(new GitArguments(["fetch"]), "/work", "/work/.git", "/work/.git", limits), new Date(5), 7, 128);
    const logged = run.loggedAs("r-1");

    assert.deepEqual([run, logged].map(t => [t.run, t.startedAt.getTime(), t.milliseconds, t.exitCode, t.id]), [[run.run, 5, 7, 128, null], [run.run, 5, 7, 128, "r-1"]]);
  });

  test("is a read also when it may load what a partial clone left out, and not when it writes", () => {
    const readOf = (run: ProgramRun): boolean => new CommandRun(run, new Date(0), 0, 0).isRead;

    assert.deepEqual([readOf(ProgramRun.readGit(new GitArguments(["log"]), "/work", limits)), readOf(ProgramRun.loadGit(new GitArguments(["diff"]), "/work", limits)),
      readOf(ProgramRun.newGit(new GitArguments(["clone"]), "/work", limits, null))], [true, true, false]);
  });
});
