/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitCommand } from "../../src/models/git-command.ts";
import { GitCommandOutput } from "../../src/models/git-command-output.ts";

describe("GitCommandOutput", () => {
  const command = new GitCommand("7", "2027-01-01T09:30:00Z", "git fetch", 128, 5, undefined, true);

  it("keeps the command and what it printed, with its line breaks, and reads back the same", () => {
    const failed = new GitCommandOutput(command, "fatal: no\n\thint\n");

    assert.deepEqual(failed.toJson(), { command: command.toJson(), output: "fatal: no\n\thint\n" });
    assert.deepEqual(GitCommandOutput.fromJson(JSON.parse(JSON.stringify(failed.toJson()))), failed);
  });

  it("refuses an empty output, one past 16000 characters, a missing command and a field it doesn't define, naming its path", () => {
    assert.equal(new GitCommandOutput(command, "x".repeat(16_000)).output.length, 16_000);
    assert.throws(() => new GitCommandOutput(command, ""), { name: "ProtocolFieldException", field: "output" });
    assert.throws(() => GitCommandOutput.fromJson({ command: command.toJson(), output: "x".repeat(16_001) }),
      { name: "ProtocolFieldException", message: "The field $.output is invalid: expected a text of at most 16000 characters." });
    assert.throws(() => GitCommandOutput.fromJson({ output: "x" }), { name: "JsonException", path: "$.command" });
    assert.throws(() => GitCommandOutput.fromJson({ command: command.toJson(), output: "x", more: 1 }), { name: "ProtocolFieldException", field: "$.more" });
  });
});
