/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostEventsState, HostingArgumentException, HostingFieldException } from "../../src/api/index.ts";

const state: HostEventsState = new HostEventsState("github.com", ["octocat/hello-world", "octocat/spoon-knife"], 2);

describe("HostEventsState", () => {
  it("returns its parts as JSON that reads back the same, and answers which repositories it covers", () => {
    const covered: string[] = ["octocat/hello-world"];
    const copied: HostEventsState = new HostEventsState("github.com", covered, 0);
    covered.push("octocat/later");

    assert.deepEqual(state.toJson(), { host: "github.com", covered: ["octocat/hello-world", "octocat/spoon-knife"], connections: 2, isOverLimit: false });
    assert.equal(HostEventsState.fromJson(new HostEventsState("github.com", [], 0, true).toJson()).isOverLimit, true);
    assert.deepEqual(HostEventsState.fromJson(JSON.parse(JSON.stringify(state.toJson()))), state);
    assert.deepEqual([state.covers("octocat/spoon-knife"), state.covers("octocat/other"), copied.covered], [true, false, ["octocat/hello-world"]]);
  });

  it("refuses a blank host, a bad or repeated path and a negative or fractional count, naming the parameter", () => {
    assert.throws(() => new HostEventsState("", [], 0), HostingArgumentException);
    assert.throws(() => new HostEventsState("", [], 0), { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new HostEventsState("github.com", ["octocat/.."], 0), { name: "HostingArgumentException", parameterName: "covered" });
    assert.throws(() => new HostEventsState("github.com", ["octocat/a", "octocat/a"], 0),
      { name: "HostingArgumentException", parameterName: "covered", message: "The argument covered is invalid: expected each path at most once." });
    assert.throws(() => new HostEventsState("github.com", [], -1), { name: "HostingArgumentException", parameterName: "connections" });
    assert.throws(() => new HostEventsState("github.com", [], 0.5), { name: "HostingArgumentException", parameterName: "connections" });
  });

  it("refuses JSON with a field it doesn't define or out of its range, naming the field by its path", () => {
    const json = state.toJson();

    assert.throws(() => HostEventsState.fromJson({ ...json, server: "github.com" }), HostingFieldException);
    assert.throws(() => HostEventsState.fromJson({ ...json, server: "github.com" }), { name: "HostingFieldException", field: "$.server" });
    assert.throws(() => HostEventsState.fromJson({ ...json, connections: -1 }, "$.state"), { name: "HostingFieldException", field: "$.state.connections" });
    assert.throws(() => HostEventsState.fromJson({ ...json, covered: [1] }), { name: "JsonException" });
    assert.throws(() => HostEventsState.fromJson({ ...json, isOverLimit: "yes" }), { name: "JsonException" });
  });
});
