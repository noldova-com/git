/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, HostRepository, HostRepositoryList } from "../../src/api/index.ts";

function rowsOf(count: number): HostRepository[] {
  return Array.from({ length: count }, (_t, i) => new HostRepository(`octocat/repository-${i + 1}`, `https://github.com/octocat/repository-${i + 1}.git`, false,
    1_700_000_000_000 - i, "octocat", false));
}

describe("HostRepositoryList", () => {
  it("returns its rows, whether the host has more and whether signed in as JSON that reads back the same, signed in by default", () => {
    const cut: HostRepositoryList = new HostRepositoryList(rowsOf(3), true);
    const rows: HostRepository[] = rowsOf(2);

    assert.deepEqual(new HostRepositoryList(rows, false).toJson(), { rows: rows.map(t => t.toJson()), hasMore: false, isSignedIn: true });
    assert.deepEqual(HostRepositoryList.fromJson(JSON.parse(JSON.stringify(cut.toJson()))), cut);
    assert.deepEqual([cut.rows.length, cut.hasMore, cut.isSignedIn, HostRepositoryList.maximumRows, new HostRepositoryList(rowsOf(300), false).rows.length],
      [3, true, true, 300, 300]);
  });

  it("answers signed out with no rows and none more", () => {
    assert.deepEqual(HostRepositoryList.signedOut().toJson(), { rows: [], hasMore: false, isSignedIn: false });
  });

  it("refuses more than 300 rows, rows while signed out, and more while signed out, naming the parameter", () => {
    assert.throws(() => new HostRepositoryList(rowsOf(301), false), { name: "HostingArgumentException", parameterName: "rows",
      message: "The argument rows is invalid: expected at most 300 repositories, and none while signed out." });
    assert.throws(() => new HostRepositoryList(rowsOf(1), false, false), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostRepositoryList([], true, false), { name: "HostingArgumentException", parameterName: "hasMore",
      message: "The argument hasMore is invalid: expected more only while signed in." });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = new HostRepositoryList(rowsOf(1), false).toJson();

    assert.throws(() => HostRepositoryList.fromJson({ ...json, total: 1 }), HostingFieldException);
    assert.throws(() => HostRepositoryList.fromJson({ rows: [], hasMore: true, isSignedIn: false }, "$.list"), { name: "HostingFieldException", field: "$.list.hasMore" });
    assert.throws(() => HostRepositoryList.fromJson({ ...json, rows: [{ ...rowsOf(1)[0]?.toJson(), pushedAt: 0 }] }),
      { name: "HostingFieldException", field: "$.rows.0.pushedAt" });
    assert.throws(() => HostRepositoryList.fromJson({ ...json, isSignedIn: 1 }), { name: "JsonException", path: "$.isSignedIn" });
  });
});
