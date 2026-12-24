/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostStepLog, StepLogOutcome } from "../../src/api/index.ts";

const log: HostStepLog = new HostStepLog(StepLogOutcome.Read, "npm test\nfailed\nexit code 1", [2, 3]);

describe("HostStepLog", () => {
  it("keeps its parts as given and returns JSON that reads back the same, also for an empty log and one that wasn't read", () => {
    assert.deepEqual(log.toJson(), { outcome: "Read", text: "npm test\nfailed\nexit code 1", errorLines: [2, 3] });
    for (const read of [log, new HostStepLog(StepLogOutcome.Read, ""), new HostStepLog(StepLogOutcome.End, "exit code 1", [1]), new HostStepLog(StepLogOutcome.Missing), new HostStepLog(StepLogOutcome.TooLarge),
      new HostStepLog(StepLogOutcome.Elsewhere)])
      assert.deepEqual(HostStepLog.fromJson(JSON.parse(JSON.stringify(read.toJson()))), read);
  });

  it("copies the error lines it is given", () => {
    const lines: number[] = [1];
    const read: HostStepLog = new HostStepLog(StepLogOutcome.Read, "failed", lines);
    lines.length = 0;

    assert.deepEqual(read.errorLines, [1]);
  });

  it("refuses a log read without its text and a text with any other outcome, naming the parameter", () => {
    for (const outcome of [StepLogOutcome.Read, StepLogOutcome.End])
      assert.throws(() => new HostStepLog(outcome), { name: "HostingArgumentException", parameterName: "text" });
    for (const outcome of [StepLogOutcome.Missing, StepLogOutcome.TooLarge, StepLogOutcome.Elsewhere])
      assert.throws(() => new HostStepLog(outcome, "x"), { name: "HostingArgumentException", parameterName: "text" });
  });

  it("refuses error lines that aren't the text's, come twice or out of order, naming the parameter", () => {
    for (const lines of [[0], [1.5], [3], [1, 1], [2, 1]])
      assert.throws(() => new HostStepLog(StepLogOutcome.Read, "a\nb", lines), { name: "HostingArgumentException", parameterName: "errorLines" }, String(lines));
    assert.throws(() => new HostStepLog(StepLogOutcome.Missing, null, [1]), { name: "HostingArgumentException", parameterName: "errorLines" });
  });

  it("refuses JSON with a field it doesn't define, an outcome it doesn't know or a part it can't take, naming the field by its path", () => {
    assert.throws(() => HostStepLog.fromJson({ ...log.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => HostStepLog.fromJson({ ...log.toJson(), outcome: "Gone" }), { name: "JsonException", path: "$.outcome" });
    assert.throws(() => HostStepLog.fromJson({ ...log.toJson(), text: null }), { name: "HostingFieldException", field: "$.text" });
  });
});
