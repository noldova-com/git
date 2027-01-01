/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitPushDestination } from "../../src/models/git-push-destination.ts";

describe("GitPushDestination", () => {
  it("keeps its mark, and reads back the same", () => {
    const destination = new GitPushDestination("9c1e");

    assert.deepEqual(destination.toJson(), { id: "9c1e" });
    assert.deepEqual(GitPushDestination.fromJson(JSON.parse(JSON.stringify(destination.toJson()))), destination);
  });

  it("carries the places it goes to only when there are any to show, one of them empty for an address without a host", () => {
    const destination = new GitPushDestination("9c1e", undefined, ["host.example:2222/team/repo", ""]);

    assert.deepEqual([destination.places, new GitPushDestination("9c1e").places], [["host.example:2222/team/repo", ""], []]);
    assert.deepEqual(destination.toJson(), { id: "9c1e", places: ["host.example:2222/team/repo", ""] });
    assert.deepEqual(GitPushDestination.fromJson(JSON.parse(JSON.stringify(destination.toJson()))), destination);
    assert.throws(() => GitPushDestination.fromJson({ id: "9c1e", places: [1] }), { name: "JsonException", path: "$.places.0" });
  });

  it("refuses an empty, missing or non-text mark and an unknown field, naming its path", () => {
    assert.throws(() => new GitPushDestination(""), { name: "ProtocolFieldException", field: "id" });
    assert.throws(() => GitPushDestination.fromJson({ id: "" }, "$.answer"), { name: "ProtocolFieldException", field: "$.answer.id" });
    assert.throws(() => GitPushDestination.fromJson({}), { name: "JsonException", path: "$.id" });
    assert.throws(() => GitPushDestination.fromJson({ id: 1 }), { name: "JsonException", path: "$.id" });
    assert.throws(() => GitPushDestination.fromJson({ id: "9c1e", url: "x" }), { name: "ProtocolFieldException", field: "$.url" });
  });
});
