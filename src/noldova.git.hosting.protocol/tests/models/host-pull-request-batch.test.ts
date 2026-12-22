/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { BranchPullRequest, HostingFieldException, HostPullRequestBatch, HostPullRequestBatchEntry, PullRequestReadFailure } from "../../src/api/index.ts";

const answered: HostPullRequestBatchEntry = HostPullRequestBatchEntry.answered(new BranchPullRequest(null, []));
const failed: HostPullRequestBatchEntry = HostPullRequestBatchEntry.failed(PullRequestReadFailure.OtherHost);

describe("HostPullRequestBatch", () => {
  it("returns its entries as JSON that reads back the same", () => {
    const batch: HostPullRequestBatch = new HostPullRequestBatch([failed], [answered, failed]);

    assert.deepEqual(batch.toJson(), { references: [failed.toJson()], branches: [answered.toJson(), failed.toJson()] });
    assert.deepEqual(HostPullRequestBatch.fromJson(JSON.parse(JSON.stringify(batch.toJson()))), batch);
  });

  it("takes 50 entries together and refuses one more, a field it doesn't define and an entry that isn't one, naming them", () => {
    const full: readonly HostPullRequestBatchEntry[] = Array.from({ length: 50 }, () => failed);

    assert.equal(new HostPullRequestBatch(full, []).references.length, 50);
    assert.throws(() => new HostPullRequestBatch(full, [answered]), { name: "HostingArgumentException", parameterName: "references" });
    assert.throws(() => HostPullRequestBatch.fromJson({ references: [], branches: [], hasMore: false }), HostingFieldException);
    assert.throws(() => HostPullRequestBatch.fromJson({ references: [{ ...failed.toJson(), failure: null }], branches: [] }),
      { name: "HostingFieldException", field: "$.references.0.failure" });
  });
});
