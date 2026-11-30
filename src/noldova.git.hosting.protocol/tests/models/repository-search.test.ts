/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostingFieldException, RepositorySearch } from "../../src/api/index.ts";

describe("RepositorySearch", () => {
  it("returns its account and text as JSON that reads back the same", () => {
    const search = new RepositorySearch(2, "hello");

    assert.deepEqual(search.toJson(), { account: 2, text: "hello" });
    assert.deepEqual(RepositorySearch.fromJson(JSON.parse(JSON.stringify(search.toJson()))), search);
  });

  it("matches a name holding its text, ignoring case and the text's outer spaces, and no other", () => {
    const search = new RepositorySearch(1, " Hello ");

    assert.deepEqual(["octocat/hello-world", "OCTOCAT/HELLO", "octocat/spoon-knife", "octocat/hell"].map(t => search.matches(t)), [true, true, false, false]);
  });

  it("refuses an account that isn't positive and a blank text, naming the parameter, and JSON with a field it doesn't define", () => {
    assert.throws(() => new RepositorySearch(0, "a"), { name: "HostingArgumentException", parameterName: "account" });
    assert.throws(() => new RepositorySearch(1, "  "), { name: "HostingArgumentException", parameterName: "text" });
    assert.throws(() => RepositorySearch.fromJson({ account: 1, text: "a", page: 2 }), HostingFieldException);
    assert.throws(() => RepositorySearch.fromJson({ account: 1, text: "" }, "$.search"), { name: "HostingFieldException", field: "$.search.text" });
  });
});
