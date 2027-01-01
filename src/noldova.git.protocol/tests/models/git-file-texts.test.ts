/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { LineEndChange } from "../../src/enums/line-end-change.ts";
import { GitFileTexts } from "../../src/models/git-file-texts.ts";

describe("GitFileTexts", () => {
  it("keeps a path's two texts, and reads back the same", () => {
    const texts = new GitFileTexts("src/a.ts", "one\n", "two\n", false, false);

    assert.deepEqual(texts.toJson(), { path: "src/a.ts", original: "one\n", modified: "two\n", binary: false, missing: false });
    assert.deepEqual(GitFileTexts.fromJson(JSON.parse(JSON.stringify(texts.toJson()))), texts);
  });

  it("keeps a binary path with two empty texts, a side that doesn't exist as an empty text, and a working tree's file that is gone", () => {
    const binary = new GitFileTexts("a.png", "", "", true, false);
    const added = new GitFileTexts("a.ts", "", "new\n", false, false);
    const deleted = new GitFileTexts("a.ts", "old\n", "", false, true);

    assert.deepEqual(GitFileTexts.fromJson(binary.toJson()), binary);
    assert.deepEqual(GitFileTexts.fromJson(added.toJson()), added);
    assert.deepEqual([GitFileTexts.fromJson(deleted.toJson()), deleted.missing], [deleted, true]);
  });

  it("keeps how the line endings and the byte order mark changed, each only when it did, and reads back the same", () => {
    for (const [lineEnds, byteOrderMark, fields] of [...Object.values(LineEndChange).map(t => [t, null, { lineEnds: t }] as const), [null, true, { byteOrderMark: true }],
      [null, false, { byteOrderMark: false }]] as const) {
      const texts = new GitFileTexts("a.ts", "o\n", "m\n", false, false, undefined, lineEnds, byteOrderMark);

      assert.deepEqual(texts.toJson(), { path: "a.ts", original: "o\n", modified: "m\n", binary: false, missing: false, ...fields });
      assert.deepEqual(GitFileTexts.fromJson(JSON.parse(JSON.stringify(texts.toJson()))), texts);
    }
    assert.throws(() => GitFileTexts.fromJson({ ...new GitFileTexts("a.ts", "", "", false, false).toJson(), lineEnds: "ToCr" }), { name: "JsonException", path: "$.lineEnds" });
  });

  it("refuses a text on a binary path, an invalid path, a missing or mistyped field and an unknown field, naming their path", () => {
    assert.throws(() => new GitFileTexts("a.png", "x", "", true, false), { name: "ProtocolFieldException", field: "original" });
    assert.throws(() => new GitFileTexts("a.png", "", "x", true, false), { name: "ProtocolFieldException", field: "modified" });
    assert.throws(() => new GitFileTexts("../a.ts", "", "", false, false), { name: "ProtocolFieldException", field: "path" });
    const json = new GitFileTexts("a.ts", "o\n", "m\n", false, false).toJson();
    assert.throws(() => GitFileTexts.fromJson({ ...json, binary: true }, "$.result"), { name: "ProtocolFieldException", field: "$.result.original" });
    assert.throws(() => GitFileTexts.fromJson({ ...json, modified: null }), { name: "JsonException", path: "$.modified" });
    assert.throws(() => GitFileTexts.fromJson({ path: "a.ts", original: "", modified: "" }), { name: "JsonException", path: "$.binary" });
    assert.throws(() => GitFileTexts.fromJson({ path: "a.ts", original: "", modified: "", binary: false }), { name: "JsonException", path: "$.missing" });
    assert.throws(() => GitFileTexts.fromJson({ ...json, merged: "" }), { name: "ProtocolFieldException", field: "$.merged" });
  });

  it("says that the index has no entry only for a staged deletion, reading back the same, and refuses a wrong value, naming its path", () => {
    const texts = new GitFileTexts("a.ts", "old", "", false, false, undefined, null, null, null, true);

    assert.deepEqual([texts.stagedMissing, texts.toJson()], [true, { path: "a.ts", original: "old", modified: "", binary: false, missing: false, stagedMissing: true }]);
    assert.deepEqual(GitFileTexts.fromJson(JSON.parse(JSON.stringify(texts.toJson()))), texts);
    assert.equal(GitFileTexts.fromJson({ path: "a.ts", original: "old", modified: "", binary: false, missing: false }).stagedMissing, false);
    assert.throws(() => GitFileTexts.fromJson({ ...texts.toJson(), stagedMissing: 1 }), { name: "JsonException", path: "$.stagedMissing" });
  });

  it("carries the repository the file was read in only when given it, reading back the same, and refuses one that is empty, naming its path", () => {
    const params = new GitFileTexts("a.ts", "old", "new", false, false, undefined, null, null, "r1");

    assert.deepEqual([params.repository, params.toJson()], ["r1", { path: "a.ts", original: "old", modified: "new", binary: false, missing: false, repository: "r1" }]);
    assert.deepEqual(GitFileTexts.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitFileTexts.fromJson({ path: "a.ts", original: "old", modified: "new", binary: false, missing: false, repository: "" }), { name: "ProtocolFieldException", field: "$.repository" });
    assert.throws(() => GitFileTexts.fromJson({ path: "a.ts", original: "old", modified: "new", binary: false, missing: false, repository: 1 }), { name: "JsonException", path: "$.repository" });
  });
});
