/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import { describe, test } from "vitest";

import { FailedRun } from "../../src/models/failed-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { FailedRuns } from "../../src/services/failed-runs.ts";

describe("FailedRuns", () => {
  const limits = new ProgramLimits(1_000, 1_000);
  const write = (name: string): ProgramRun => ProgramRun.writeGit(new GitArguments([name]), "/work", "/work/.git", "/work/.git", limits);
  const failed = (run: ProgramRun, errors: string): FailedRun =>
    new FailedRun(run, new ProgramResult(new ProcessExit(1, null), Buffer.alloc(0), Buffer.from(errors), false), new Date(0), 0);

  test("finds the last run that printed the text, or else the last that changes something, with the id it was logged under", async () => {
    const first = failed(write("fetch"), "same");
    const second = failed(write("merge"), "same");
    const read = failed(ProgramRun.readGit(new GitArguments(["log"]), "/work", limits), "read");

    await FailedRuns.runAsync(async runs => {
      assert.equal(runs.find("same"), null);
      for (const run of [first, second, read])
        FailedRuns.add(run);
      FailedRuns.setLogged(second.run, "7");

      assert.deepEqual([runs.find("same"), runs.find("read"), runs.find("put together")], [second, read, second]);
      assert.deepEqual([runs.idOf(second), runs.idOf(first)], ["7", null]);
    });
  });

  test("keeps the runs of work that overlaps apart, and none outside of any", async () => {
    const workAsync = async (run: FailedRun): Promise<FailedRun | null> => await FailedRuns.runAsync(async runs => {
      await setImmediate();
      FailedRuns.add(run);
      await setImmediate();
      return runs.find("same");
    });
    const runs = [failed(write("fetch"), "same"), failed(write("push"), "same")] as const;

    FailedRuns.add(runs[0]);
    FailedRuns.setLogged(runs[0].run, "7");
    assert.deepEqual(await Promise.all(runs.map(workAsync)), runs);
  });
});
