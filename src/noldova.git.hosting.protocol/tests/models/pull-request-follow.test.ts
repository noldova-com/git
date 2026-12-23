/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, type HostReference, PullRequestFollow } from "../../src/api/index.ts";
import { SampleReferences } from "../fixtures/sample-references.fixture.ts";

describe("PullRequestFollow", () => {
  it("returns its parts as JSON that reads back the same, up to 500 references in their order", () => {
    const list: PullRequestFollow = new PullRequestFollow("work-panel", SampleReferences.of(500));
    const references: HostReference[] = SampleReferences.of(2);

    assert.deepEqual(new PullRequestFollow("work-panel", references).toJson(), { follower: "work-panel", references: references.map(t => t.toJson()), isOpened: false });
    assert.deepEqual(PullRequestFollow.fromJson(JSON.parse(JSON.stringify(list.toJson()))), list);
    assert.deepEqual(PullRequestFollow.fromJson({ follower: "work-panel", references: [] }), new PullRequestFollow("work-panel", []));
    assert.equal(PullRequestFollow.fromJson(new PullRequestFollow("work-panel", references, true).toJson()).isOpened, true);
  });

  it("refuses more than 500 references and a blank follower, naming the parameter", () => {
    assert.throws(() => new PullRequestFollow("work-panel", SampleReferences.of(501)), { name: "HostingArgumentException", parameterName: "references",
      message: "The argument references is invalid: expected at most 500 references." });
    assert.throws(() => new PullRequestFollow(" ", []), { name: "HostingArgumentException", parameterName: "follower" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new PullRequestFollow("work-panel", SampleReferences.of(1)).toJson();

    assert.throws(() => PullRequestFollow.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => PullRequestFollow.fromJson({ ...json, references: [{ ...SampleReferences.of(1)[0]?.toJson(), number: 0 }] }, "$.list"),
      { name: "HostingFieldException", field: "$.list.references.0.number" });
    assert.throws(() => PullRequestFollow.fromJson({ follower: "work-panel", }), { name: "JsonException", path: "$.references" });
  });
});
