/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { DiffScopeKind } from "../../src/enums/diff-scope-kind.ts";
import { DiffScope } from "../../src/models/diff-scope.ts";
import { GitDiffParams } from "../../src/models/git-diff-params.ts";

describe("GitDiffParams", () => {
  it("accepts a relative original path only with a staged destination", () => {
    const data = { folder: "/repo", scope: { kind: "Staged" }, path: "docs/new.txt", originalPath: "old.txt" };
    assert.deepEqual(GitDiffParams.fromJson(data).toJson(), data);
    for (const invalid of [
      { ...data, originalPath: "../old.txt" },
      { ...data, scope: { kind: "Worktree" } },
      { folder: data.folder, scope: data.scope, originalPath: data.originalPath }
    ])
      assert.throws(() => GitDiffParams.fromJson(invalid), { name: "ProtocolFieldException", field: "$.originalPath" });
  });

  it("keeps its folder and scope, and reads back the same", () => {
    const params = new GitDiffParams("/repo", new DiffScope(DiffScopeKind.Range, "main", "HEAD"));

    assert.deepEqual(params.toJson(), { folder: "/repo", scope: { kind: "Range", from: "main", to: "HEAD" } });
    assert.deepEqual(GitDiffParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("keeps the one file it reads, written only when set, and reads it back", () => {
    const params = new GitDiffParams("/repo", new DiffScope(DiffScopeKind.Worktree), "src/a.ts");

    assert.deepEqual([params.path, new GitDiffParams("/repo", new DiffScope(DiffScopeKind.Worktree)).path], ["src/a.ts", null]);
    assert.deepEqual(params.toJson(), { folder: "/repo", scope: { kind: "Worktree" }, path: "src/a.ts" });
    assert.deepEqual(GitDiffParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("refuses a file path that is absolute, climbs out of the folder or isn't a string, naming its path", () => {
    const scope = { kind: "Worktree" };

    assert.throws(() => new GitDiffParams("/repo", new DiffScope(DiffScopeKind.Worktree), "/etc/passwd"), { name: "ProtocolFieldException", field: "path" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope, path: "../a.ts" }), { name: "ProtocolFieldException", field: "$.path" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope, path: 1 }), { name: "JsonException", path: "$.path" });
  });

  it("refuses a relative folder, a missing, null or invalid scope and an unknown field, naming its path", () => {
    const scope = { kind: "Staged" };

    assert.throws(() => new GitDiffParams("repo", new DiffScope(DiffScopeKind.Worktree)), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "repo", scope }, "$.params"), { name: "ProtocolFieldException", field: "$.params.folder" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo" }), { name: "JsonException", path: "$.scope" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope: null }), { name: "JsonException", path: "$.scope" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope: { ...scope, kind: "Index" } }), { name: "JsonException", path: "$.scope.kind" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope: { ...scope, from: "main" } }), { name: "ProtocolFieldException", field: "$.scope.from" });
    assert.throws(() => GitDiffParams.fromJson({ folder: "/repo", scope, paths: [] }), { name: "ProtocolFieldException", field: "$.paths" });
  });
});
