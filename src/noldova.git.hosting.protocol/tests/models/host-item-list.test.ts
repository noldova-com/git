/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostItem, HostItemList, ReferenceKind, ReferenceState } from "../../src/api/index.ts";
import { SampleReferences } from "../fixtures/sample-references.fixture.ts";

describe("HostItemList", () => {
  const itemsOf = (count: number): HostItem[] => SampleReferences.of(count).map(t =>
    new HostItem(t, ReferenceKind.Issue, ReferenceState.Open, "Fix the greeting", "https://github.com/team/repo/issues/1", null,
      1_793_000_000_000, null, 0, null));

  it("returns its items as JSON that reads back the same, up to 500 in their order", () => {
    const list: HostItemList = new HostItemList(itemsOf(500));
    const items: HostItem[] = itemsOf(2);

    assert.deepEqual(new HostItemList(items).toJson(), { items: items.map(t => t.toJson()) });
    assert.deepEqual(HostItemList.fromJson(JSON.parse(JSON.stringify(list.toJson()))), list);
    assert.deepEqual(HostItemList.fromJson({ items: [] }).items, []);
  });

  it("refuses more than 500 items, naming the parameter", () => {
    assert.throws(() => new HostItemList(itemsOf(501)), { name: "HostingArgumentException", parameterName: "items",
      message: "The argument items is invalid: expected at most 500 items." });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new HostItemList(itemsOf(1)).toJson();

    assert.throws(() => HostItemList.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => HostItemList.fromJson({ ...json, items: [{ ...itemsOf(1)[0]?.toJson(), comments: -1 }] }, "$.list"),
      { name: "HostingFieldException", field: "$.list.items.0.comments" });
    assert.throws(() => HostItemList.fromJson({ }), { name: "JsonException", path: "$.items" });
  });
});
