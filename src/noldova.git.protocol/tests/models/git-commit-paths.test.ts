/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { GitCommitPath } from "../../src/models/git-commit-path.ts";
import { GitCommitPaths } from "../../src/models/git-commit-paths.ts";

const id: string = "0123456789abcdef0123456789abcdef01234567";

describe("GitCommitPaths", () => {
  it("keeps each commit's id and changed paths, as its own copies, and reads back the same", () => {
    const paths: string[] = ["src/a.ts", "docs/read me.md"];
    const commits: GitCommitPath[] = [new GitCommitPath(id, paths), new GitCommitPath(id, [])];
    const answer = new GitCommitPaths(commits);
    paths.push("more.txt");
    commits.pop();

    assert.deepEqual(answer.toJson(), { commits: [{ id, paths: ["src/a.ts", "docs/read me.md"] }, { id, paths: [] }] });
    assert.deepEqual(GitCommitPaths.fromJson(JSON.parse(JSON.stringify(answer.toJson()))), answer);
  });

  it("refuses a short id, a path that isn't relative to the repository, too many paths or commits, and unknown fields", () => {
    const commit = new GitCommitPath(id, ["a.txt"]);

    assert.throws(() => GitCommitPath.fromJson({ id: "abc", paths: [] }), { name: "ProtocolFieldException", field: "$.id" });
    assert.throws(() => GitCommitPath.fromJson({ id, paths: ["a.txt", "/etc/passwd"] }), { name: "ProtocolFieldException", field: "$.paths.1" });
    assert.throws(() => new GitCommitPath(id, ["../a.txt"]), { name: "ProtocolFieldException", field: "paths.0" });
    assert.throws(() => new GitCommitPath(id, Array.from({ length: 10_001 }, () => "a.txt")), { name: "ProtocolFieldException", field: "paths" });
    assert.throws(() => GitCommitPath.fromJson({ id, paths: [], subject: "" }), { name: "ProtocolFieldException" });
    assert.throws(() => new GitCommitPaths(Array.from({ length: 5_001 }, () => commit)), { name: "ProtocolFieldException", field: "commits" });
    assert.throws(() => GitCommitPaths.fromJson({ commits: [], truncated: false }), { name: "ProtocolFieldException" });
  });
});
