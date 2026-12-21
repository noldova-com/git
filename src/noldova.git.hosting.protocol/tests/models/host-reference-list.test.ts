/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostReference, HostReferenceList } from "../../src/api/index.ts";

function referencesOf(count: number): HostReference[] {
  return Array.from({ length: count }, (_t, i) => new HostReference("git-github", "octocat", "hello-world", i + 1));
}

describe("HostReferenceList", () => {
  it("returns its parts as JSON that reads back the same, up to 500 references in their order", () => {
    const list: HostReferenceList = new HostReferenceList(referencesOf(500));
    const references: HostReference[] = referencesOf(2);

    assert.deepEqual(new HostReferenceList(references).toJson(), { references: references.map(t => t.toJson()) });
    assert.deepEqual(HostReferenceList.fromJson(JSON.parse(JSON.stringify(list.toJson()))), list);
    assert.deepEqual(HostReferenceList.fromJson({ references: [] }).references, []);
  });

  it("refuses more than 500 references, naming the parameter", () => {
    assert.throws(() => new HostReferenceList(referencesOf(501)), { name: "HostingArgumentException", parameterName: "references",
      message: "The argument references is invalid: expected at most 500 references." });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new HostReferenceList(referencesOf(1)).toJson();

    assert.throws(() => HostReferenceList.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => HostReferenceList.fromJson({ ...json, references: [{ ...referencesOf(1)[0]?.toJson(), number: 0 }] }, "$.list"),
      { name: "HostingFieldException", field: "$.list.references.0.number" });
    assert.throws(() => HostReferenceList.fromJson({ }), { name: "JsonException", path: "$.references" });
  });
});
