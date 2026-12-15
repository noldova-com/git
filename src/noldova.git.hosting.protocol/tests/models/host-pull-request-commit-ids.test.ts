/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostPullRequestCommitIds } from "../../src/api/index.ts";

const ID: string = "9fceb02d0ae598e95dc970b74767f19372d61af8";

describe("HostPullRequestCommitIds", () => {
  it("returns its ids and that they are known as JSON that reads back the same, known by default", () => {
    const commits = new HostPullRequestCommitIds(Array.from({ length: 100 }, () => ID));

    assert.deepEqual(new HostPullRequestCommitIds([ID]).toJson(), { ids: [ID], isKnown: true });
    assert.deepEqual(HostPullRequestCommitIds.fromJson(JSON.parse(JSON.stringify(commits.toJson()))), commits);
    assert.deepEqual([commits.ids.length, commits.isKnown, HostPullRequestCommitIds.maximumCount], [100, true, 100]);
  });

  it("answers ids that aren't known as none, apart from a pull request without commits", () => {
    assert.deepEqual(HostPullRequestCommitIds.unknown().toJson(), { ids: [], isKnown: false });
    assert.deepEqual(new HostPullRequestCommitIds([]).toJson(), { ids: [], isKnown: true });
  });

  it("refuses more than 100 ids, ids that aren't known and an id that isn't a full hash", () => {
    const message: string = "The argument ids is invalid: expected at most 100 commits, and none while they aren't known.";

    assert.throws(() => new HostPullRequestCommitIds(Array.from({ length: 101 }, () => ID)), { name: "HostingArgumentException", parameterName: "ids", message });
    assert.throws(() => new HostPullRequestCommitIds([ID], false), { name: "HostingArgumentException", parameterName: "ids", message });
    assert.throws(() => new HostPullRequestCommitIds([ID, "9fceb02"]), { name: "HostingArgumentException", parameterName: "ids" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    assert.throws(() => HostPullRequestCommitIds.fromJson({ ids: [ID], isKnown: true, hasMore: false }), HostingFieldException);
    assert.throws(() => HostPullRequestCommitIds.fromJson({ ids: ["x"], isKnown: true }, "$.commits"), { name: "HostingFieldException", field: "$.commits.ids" });
    assert.throws(() => HostPullRequestCommitIds.fromJson({ ids: [ID] }), { name: "JsonException", path: "$.isKnown" });
  });
});
