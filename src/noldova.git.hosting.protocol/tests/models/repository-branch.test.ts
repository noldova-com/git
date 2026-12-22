/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, RepositoryBranch } from "../../src/api/index.ts";

describe("RepositoryBranch", () => {
  it("returns a branch as JSON that reads back the same", () => {
    const branch: RepositoryBranch = new RepositoryBranch("github.com", "octocat/hello-world", "fix-bug");

    assert.deepEqual(branch.toJson(), { host: "github.com", path: "octocat/hello-world", branch: "fix-bug" });
    assert.deepEqual(RepositoryBranch.fromJson(JSON.parse(JSON.stringify(branch.toJson()))), branch);
  });

  it("refuses a blank host, a path with a '.' or '..' name and a blank branch, naming the parameter", () => {
    assert.throws(() => new RepositoryBranch(" ", "octocat/hello-world", "main"), { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new RepositoryBranch("github.com", "octocat/..", "main"), { name: "HostingArgumentException", parameterName: "path" });
    assert.throws(() => new RepositoryBranch("github.com", "octocat/hello-world", " "), { name: "HostingArgumentException", parameterName: "branch" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new RepositoryBranch("github.com", "octocat/hello-world", "main").toJson();

    assert.throws(() => RepositoryBranch.fromJson({ ...json, page: 1 }), HostingFieldException);
    assert.throws(() => RepositoryBranch.fromJson({ ...json, branch: "" }, "$.branches.0"), { name: "HostingFieldException", field: "$.branches.0.branch" });
    assert.throws(() => RepositoryBranch.fromJson({ ...json, host: 1 }), { name: "JsonException", path: "$.host" });
  });
});
