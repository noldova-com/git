/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostRepository } from "../../src/api/index.ts";

describe("HostRepository", () => {
  it("returns its name, clone address, privacy, last push, owner and fork mark as JSON that reads back the same, with or without a push time", () => {
    const pushed = new HostRepository("octocat/hello-world", "https://github.com/octocat/hello-world.git", true, 1_700_000_000_000, "octocat", true);
    const unknown = new HostRepository("Fabrikam/Website", "https://dev.azure.com/fabrikam/Fabrikam/_git/Website", false, null, "Fabrikam", false);

    assert.deepEqual(pushed.toJson(), { name: "octocat/hello-world", url: "https://github.com/octocat/hello-world.git", isPrivate: true, pushedAt: 1_700_000_000_000,
      owner: "octocat", isFork: true });
    assert.deepEqual([HostRepository.fromJson(JSON.parse(JSON.stringify(pushed.toJson()))), HostRepository.fromJson(unknown.toJson())], [pushed, unknown]);
  });

  it("refuses an empty name, an address that isn't https, a push time that isn't positive and a blank owner, naming the parameter", () => {
    assert.throws(() => new HostRepository("", "https://github.com/a/b.git", false, null, "a", false), { name: "HostingArgumentException", parameterName: "name" });
    assert.throws(() => new HostRepository("a/b", "git@github.com:a/b.git", false, null, "a", false), { name: "HostingArgumentException", parameterName: "url" });
    assert.throws(() => new HostRepository("a/b", "https://github.com/a/b.git", false, 0, "a", false), { name: "HostingArgumentException", parameterName: "pushedAt" });
    assert.throws(() => new HostRepository("a/b", "https://github.com/a/b.git", false, null, " ", false), { name: "HostingArgumentException", parameterName: "owner" });
  });

  it("refuses JSON with a field it doesn't define or of the wrong type, naming the field by its path", () => {
    const json = new HostRepository("a/b", "https://github.com/a/b.git", false, null, "a", false).toJson();

    assert.throws(() => HostRepository.fromJson({ ...json, sshUrl: "git@github.com:a/b.git" }), HostingFieldException);
    assert.throws(() => HostRepository.fromJson({ ...json, url: "http://github.com/a/b.git" }, "$.row"), { name: "HostingFieldException", field: "$.row.url" });
    assert.throws(() => HostRepository.fromJson({ ...json, isPrivate: "no" }), { name: "JsonException", path: "$.isPrivate" });
    assert.throws(() => HostRepository.fromJson({ ...json, isFork: undefined }), { name: "JsonException", path: "$.isFork" });
    assert.throws(() => HostRepository.fromJson({ ...json, owner: "" }, "$.row"), { name: "HostingFieldException", field: "$.row.owner" });
  });
});
