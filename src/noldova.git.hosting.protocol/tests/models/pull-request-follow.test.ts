/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostReference, PullRequestFollow } from "../../src/api/index.ts";

function referencesOf(count: number): HostReference[] {
  return Array.from({ length: count }, (_t, i) => new HostReference("git-github", "octocat", "hello-world", i + 1));
}

describe("PullRequestFollow", () => {
  it("returns its parts as JSON that reads back the same, up to 500 references in their order", () => {
    const list: PullRequestFollow = new PullRequestFollow("work-panel", referencesOf(500));
    const references: HostReference[] = referencesOf(2);

    assert.deepEqual(new PullRequestFollow("work-panel", references).toJson(), { follower: "work-panel", references: references.map(t => t.toJson()) });
    assert.deepEqual(PullRequestFollow.fromJson(JSON.parse(JSON.stringify(list.toJson()))), list);
    assert.deepEqual(PullRequestFollow.fromJson({ follower: "work-panel", references: [] }).references, []);
  });

  it("refuses more than 500 references and a blank follower, naming the parameter", () => {
    assert.throws(() => new PullRequestFollow("work-panel", referencesOf(501)), { name: "HostingArgumentException", parameterName: "references",
      message: "The argument references is invalid: expected at most 500 references." });
    assert.throws(() => new PullRequestFollow(" ", []), { name: "HostingArgumentException", parameterName: "follower" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new PullRequestFollow("work-panel", referencesOf(1)).toJson();

    assert.throws(() => PullRequestFollow.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => PullRequestFollow.fromJson({ ...json, references: [{ ...referencesOf(1)[0]?.toJson(), number: 0 }] }, "$.list"),
      { name: "HostingFieldException", field: "$.list.references.0.number" });
    assert.throws(() => PullRequestFollow.fromJson({ follower: "work-panel", }), { name: "JsonException", path: "$.references" });
  });
});
