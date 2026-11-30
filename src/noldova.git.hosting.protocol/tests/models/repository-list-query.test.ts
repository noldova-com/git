/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { AccountQuery, HostingFieldException, RepositoryListQuery } from "../../src/api/index.ts";

describe("RepositoryListQuery", () => {
  it("returns its account and whether it is fresh as JSON that reads back the same", () => {
    const queries = [new RepositoryListQuery(2, true), new RepositoryListQuery(3, false)];

    assert.deepEqual(queries.map(t => t.toJson()), [{ account: 2, isFresh: true }, { account: 3, isFresh: false }]);
    assert.deepEqual(queries.map(t => RepositoryListQuery.fromJson(JSON.parse(JSON.stringify(t.toJson())))), queries);
  });

  it("reads an account query's JSON, which holds no isFresh, as a query that isn't fresh", () => {
    assert.deepEqual(RepositoryListQuery.fromJson(new AccountQuery(4).toJson()), new RepositoryListQuery(4, false));
  });

  it("refuses an account that isn't positive, naming the parameter, and JSON with a field it doesn't define or an isFresh that isn't true or false", () => {
    assert.throws(() => new RepositoryListQuery(0, false), { name: "HostingArgumentException", parameterName: "account" });
    assert.throws(() => RepositoryListQuery.fromJson({ account: 1, isFresh: true, page: 2 }), HostingFieldException);
    assert.throws(() => RepositoryListQuery.fromJson({ account: 0 }, "$.query"), { name: "HostingFieldException", field: "$.query.account" });
    assert.throws(() => RepositoryListQuery.fromJson({ account: 1, isFresh: "yes" }), { name: "JsonException" });
  });
});
