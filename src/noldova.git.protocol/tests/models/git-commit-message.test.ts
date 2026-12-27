/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { GitCommitMessage } from "../../src/models/git-commit-message.ts";

describe("GitCommitMessage", () => {
  const id = "0123456789abcdef0123456789abcdef01234567";

  it("keeps its id and whole message, reads back the same, and refuses a short id, a NUL and an unknown field, naming its path", () => {
    const message = new GitCommitMessage(id, "Two lines\nof subject\n\nWhy.");

    assert.deepEqual(message.toJson(), { id, message: "Two lines\nof subject\n\nWhy." });
    assert.deepEqual(GitCommitMessage.fromJson(JSON.parse(JSON.stringify(message.toJson()))), message);
    assert.throws(() => GitCommitMessage.fromJson({ id: "01", message: "a" }), { name: "ProtocolFieldException", field: "$.id" });
    assert.throws(() => GitCommitMessage.fromJson({ id, message: "a\0b" }), { name: "ProtocolFieldException", field: "$.message" });
    assert.throws(() => GitCommitMessage.fromJson({ id, message: "a", extra: 1 }), { name: "ProtocolFieldException" });
  });
});
