/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { LogPoint } from "../../../src/app/models/log-point.ts";
import { ShownLog } from "../../../src/app/models/shown-log.ts";

function linesOf(count: number): string {
  return Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n");
}

describe("ShownLog", () => {
  it("numbers a whole log's lines and marks its errors", () => {
    const log: ShownLog = new ShownLog("one\n\nthree", [3], false);

    expect([log.isEnd, log.source, log.blocks.flatMap(t => t.lines.map(u => [u.number, u.text, u.isError]))])
      .toEqual([false, null, [[1, "one", false], [2, "", false], [3, "three", true]]]);
  });

  it("gives the end of a log no numbers, since the real ones aren't known", () => {
    const log: ShownLog = new ShownLog("one\ntwo", [2], true);

    expect([log.isEnd, log.blocks.flatMap(t => t.lines.map(u => [u.number, u.isError]))]).toEqual([true, [[null, false], [null, true]]]);
  });

  it("draws up to 400 lines whole and only the ones in view of a longer log, in blocks of 100", () => {
    const whole: ShownLog = new ShownLog(linesOf(400), [], false);
    const long: ShownLog = new ShownLog(linesOf(401), [401], false);

    expect([whole.source, whole.blocks.length, long.source === null, long.blocks.map(t => t.lines.length), long.blocks.at(-1)?.lines.map(t => [t.number, t.isError])])
      .toEqual([null, 4, false, [100, 100, 100, 100, 1], [[401, true]]]);
  });

  it("gives the text between two of its points in either order, also of lines that aren't drawn", () => {
    const log: ShownLog = new ShownLog("first\n\nthird", [], false);
    const from: LogPoint = new LogPoint(0, 2);
    const to: LogPoint = new LogPoint(2, 3);

    expect([log.textBetween(log.start, log.end), log.textBetween(from, to), log.textBetween(to, from), log.textBetween(from, new LogPoint(0, 4)), log.textBetween(to, to)])
      .toEqual(["first\n\nthird", "rst\n\nthi", "rst\n\nthi", "rs", ""]);
  });

  it("is made of a log's text, and knows the end of one", () => {
    const logs = [null, new HostStepLog(StepLogOutcome.Missing), new HostStepLog(StepLogOutcome.Read, "one"), new HostStepLog(StepLogOutcome.End, "one")];

    expect(logs.map(t => ShownLog.of(t)?.isEnd)).toEqual([undefined, undefined, false, true]);
  });
});
