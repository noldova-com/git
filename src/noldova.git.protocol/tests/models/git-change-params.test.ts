/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitChangeParams } from "../../src/models/git-change-params.ts";

describe("GitChangeParams", () => {
  class Refusal {
    public readonly field: string;
    public readonly change: Readonly<Record<string, unknown>>;

    public constructor(field: string, change: Readonly<Record<string, unknown>>) {
      this.field = field;
      this.change = change;
    }
  }

  it("keeps its parts, and reads back the same", () => {
    const params = new GitChangeParams("/home/a/repo", "src/a.ts", 3, 4, 3, 6, "one\n", "", "f1");

    assert.deepEqual(params.toJson(), {
      folder: "/home/a/repo", path: "src/a.ts", originalStart: 3, originalEnd: 4, modifiedStart: 3, modifiedEnd: 6,
      original: "one\n", modified: "", basedOn: "f1"
    });
    assert.deepEqual(GitChangeParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("takes a change that only adds lines and one that only removes them", () => {
    const [added, removed] = [new GitChangeParams("/a", "b", 2, 2, 2, 3, "", "", "f1"), new GitChangeParams("/a", "b", 2, 3, 2, 2, "", "", "f1")];

    assert.deepEqual([added.originalEnd, added.modifiedEnd, removed.originalEnd, removed.modifiedEnd], [2, 3, 3, 2]);
  });

  it("refuses a line that isn't a count, a range that ends before it starts, a change of no line, a missing part and an unknown field, naming its path", () => {
    const json = new GitChangeParams("/home/a/repo", "src/a.ts", 3, 4, 3, 6, "", "", "f1").toJson();
    const refusals: readonly Refusal[] = [
      new Refusal("folder", { folder: "repo" }), new Refusal("path", { path: "../a.ts" }), new Refusal("originalStart", { originalStart: -1 }),
      new Refusal("originalEnd", { originalEnd: -1 }), new Refusal("modifiedStart", { modifiedStart: -1 }), new Refusal("modifiedEnd", { modifiedEnd: -1 }),
      new Refusal("originalEnd", { originalEnd: 2 }), new Refusal("modifiedEnd", { modifiedEnd: 2 }),
      new Refusal("modifiedEnd", { originalEnd: 3, modifiedEnd: 3 }), new Refusal("basedOn", { basedOn: "" }), new Refusal("lines", { lines: [1] })
    ];

    for (const { field, change } of refusals)
      assert.throws(() => GitChangeParams.fromJson({ ...json, ...change }, "$.params"), { name: "ProtocolFieldException", field: `$.params.${field}` });
    for (const field of ["modifiedStart", "original", "modified"])
      assert.throws(() => GitChangeParams.fromJson({ ...json, [field]: undefined }), { name: "JsonException", path: `$.${field}` });
  });

  it("carries the repository the file was read in only when given it, reading back the same, and refuses one that is empty, naming its path", () => {
    const params = new GitChangeParams("/repo", "a.ts", 0, 1, 0, 1, "old", "new", "f1", undefined, "r1");

    assert.deepEqual([params.repository, params.toJson()], ["r1", { folder: "/repo", path: "a.ts", originalStart: 0, originalEnd: 1, modifiedStart: 0, modifiedEnd: 1, original: "old", modified: "new", basedOn: "f1", repository: "r1" }]);
    assert.deepEqual(GitChangeParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitChangeParams.fromJson({ folder: "/repo", path: "a.ts", originalStart: 0, originalEnd: 1, modifiedStart: 0, modifiedEnd: 1, original: "old", modified: "new", basedOn: "f1", repository: "" }), { name: "ProtocolFieldException", field: "$.repository" });
    assert.throws(() => GitChangeParams.fromJson({ folder: "/repo", path: "a.ts", originalStart: 0, originalEnd: 1, modifiedStart: 0, modifiedEnd: 1, original: "old", modified: "new", basedOn: "f1", repository: 1 }), { name: "JsonException", path: "$.repository" });
  });
});
