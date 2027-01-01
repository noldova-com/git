/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitShownFile } from "../../src/models/git-shown-file.ts";

describe("GitShownFile", () => {
  it("keeps a shown text, an empty one, a binary file's missing text and a file that was gone, and reads back the same", () => {
    const files = [new GitShownFile("new\n", false), new GitShownFile("", false), new GitShownFile(null, false), new GitShownFile("", true)];

    assert.deepEqual(files.map(t => t.toJson()), [{ text: "new\n", missing: false }, { text: "", missing: false }, { missing: false }, { text: "", missing: true }]);
    assert.deepEqual(files.map(t => GitShownFile.fromJson(JSON.parse(JSON.stringify(t.toJson())))), files);
  });

  it("refuses a text for a file that was gone, a missing or wrong field and an unknown one, naming their path", () => {
    assert.throws(() => new GitShownFile("x", true), { name: "ProtocolFieldException", field: "text", message: "The field text is invalid: expected no text for a missing file." });
    assert.throws(() => GitShownFile.fromJson({ text: "x" }, "$.shown"), { name: "JsonException", path: "$.shown.missing" });
    assert.throws(() => GitShownFile.fromJson({ text: 1, missing: false }), { name: "JsonException", path: "$.text" });
    assert.throws(() => GitShownFile.fromJson({ missing: false, path: "a" }), { name: "ProtocolFieldException", field: "$.path" });
  });
});
