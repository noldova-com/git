/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { ProcessExit } from "@noldova/desktop.runtime";
import { describe, test } from "vitest";

import { FailedRun } from "../../src/models/failed-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";

describe("FailedRun", () => {
  const limits = new ProgramLimits(1_000, 1_000);
  const result = new ProgramResult(new ProcessExit(128, null), Buffer.from("out\n"), Buffer.from("fatal: no\n"), false);

  test("says how it ended, and knows the text a failure took from it: its errors, or its output and its errors", () => {
    const run = new FailedRun(ProgramRun.writeGit(new GitArguments(["fetch"]), "/work", "/work/.git", "/work/.git", limits), result, new Date(5), 7);

    assert.deepEqual([run.exitCode, run.isRead, run.startedAt.getTime(), run.milliseconds], [128, false, 5, 7]);
    assert.deepEqual(["fatal: no\n", "out\nfatal: no\n", "out\n", "fatal: no"].map(t => run.hasPrinted(t)), [true, true, false, false]);
  });

  test("is a read only when git could change nothing", () => {
    const readOf = (run: ProgramRun): boolean => new FailedRun(run, result, new Date(0), 0).isRead;

    assert.deepEqual([readOf(ProgramRun.readGit(new GitArguments(["log"]), "/work", limits)), readOf(ProgramRun.loadGit(new GitArguments(["fetch"]), "/work", limits))], [true, false]);
  });
});
