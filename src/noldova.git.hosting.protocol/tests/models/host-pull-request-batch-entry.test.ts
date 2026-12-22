/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { BranchPullRequest, HostingFieldException, HostPullRequestBatchEntry, PullRequestReadFailure } from "../../src/api/index.ts";

const none: BranchPullRequest = new BranchPullRequest(null, []);

describe("HostPullRequestBatchEntry", () => {
  it("returns an answer, a failure and a used-up limit as JSON that reads back the same", () => {
    const entries: readonly HostPullRequestBatchEntry[] = [HostPullRequestBatchEntry.answered(none),
      HostPullRequestBatchEntry.failed(PullRequestReadFailure.NotFound), HostPullRequestBatchEntry.failed(PullRequestReadFailure.RateLimited,
        1_800_000_000_000)];

    assert.deepEqual(entries.map(t => t.toJson()), [{ answer: none.toJson(), failure: null, rateLimitedUntil: null },
      { answer: null, failure: "NotFound", rateLimitedUntil: null }, { answer: null, failure: "RateLimited", rateLimitedUntil: 1_800_000_000_000 }]);
    assert.deepEqual(entries.map(t => HostPullRequestBatchEntry.fromJson(JSON.parse(JSON.stringify(t.toJson())))), entries);
  });

  it("refuses both or neither of an answer and a failure, and a time that doesn't go with the failure, naming the parameter", () => {
    const failure = { name: "HostingArgumentException", parameterName: "failure" };
    const until = { name: "HostingArgumentException", parameterName: "rateLimitedUntil" };

    assert.throws(() => new HostPullRequestBatchEntry(null, null), failure);
    assert.throws(() => new HostPullRequestBatchEntry(none, PullRequestReadFailure.NotFound), failure);
    assert.throws(() => HostPullRequestBatchEntry.failed(PullRequestReadFailure.RateLimited), until);
    assert.throws(() => HostPullRequestBatchEntry.failed(PullRequestReadFailure.Unavailable, 1), until);
    assert.throws(() => HostPullRequestBatchEntry.failed(PullRequestReadFailure.RateLimited, 0), until);
  });

  it("refuses JSON with a field or a failure it doesn't define, naming the field by its path", () => {
    const json = HostPullRequestBatchEntry.failed(PullRequestReadFailure.SignedOut).toJson();

    assert.throws(() => HostPullRequestBatchEntry.fromJson({ ...json, number: 1 }), HostingFieldException);
    assert.throws(() => HostPullRequestBatchEntry.fromJson({ ...json, failure: "Lost" }), { name: "JsonException", path: "$.failure" });
    assert.throws(() => HostPullRequestBatchEntry.fromJson({ ...json, failure: null }, "$.branches.1"),
      { name: "HostingFieldException", field: "$.branches.1.failure" });
  });
});
