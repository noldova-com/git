/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostRepositoryOrigin } from "../../src/api/index.ts";

describe("HostRepositoryOrigin", () => {
  it("returns a fork's path and its original repository's as JSON that reads back the same", () => {
    const origin = new HostRepositoryOrigin("mona/hello-world", "octocat/hello-world");

    assert.deepEqual(origin.toJson(), { path: "mona/hello-world", originalPath: "octocat/hello-world" });
    assert.deepEqual(HostRepositoryOrigin.fromJson(JSON.parse(JSON.stringify(origin.toJson()))), origin);
  });

  it("tells a repository that isn't a fork from one that isn't known", () => {
    assert.deepEqual(new HostRepositoryOrigin("octocat/hello-world", null).toJson(), { path: "octocat/hello-world", originalPath: null });
    assert.deepEqual(HostRepositoryOrigin.unknown().toJson(), { path: null, originalPath: null });
  });

  it("refuses a path that isn't one, and an original repository without the fork's own path", () => {
    assert.throws(() => new HostRepositoryOrigin("mona/../hello", null), { name: "HostingArgumentException", parameterName: "path" });
    assert.throws(() => new HostRepositoryOrigin("mona/hello-world", ""), { name: "HostingArgumentException", parameterName: "originalPath" });
    assert.throws(() => new HostRepositoryOrigin(null, "octocat/hello-world"), { name: "HostingArgumentException", parameterName: "originalPath",
      message: "The argument originalPath is invalid: expected none while the repository isn't known." });
  });

  it("refuses JSON with a field it doesn't define, without one it needs or out of its range, naming the field by its path", () => {
    assert.throws(() => HostRepositoryOrigin.fromJson({ path: null, originalPath: null, isFork: false }), HostingFieldException);
    assert.throws(() => HostRepositoryOrigin.fromJson({ path: null, originalPath: "octocat/hello-world" }, "$.origin"),
      { name: "HostingFieldException", field: "$.origin.originalPath" });
    assert.throws(() => HostRepositoryOrigin.fromJson({ path: "mona/hello-world" }), { name: "JsonException", path: "$.originalPath" });
  });
});
