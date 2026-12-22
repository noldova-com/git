/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { JsonReader } from "@noldova/context.json";
import { describe, it } from "vitest";

import { EventSubscription } from "../../src/models/event-subscription.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";

const { types } = new FakeEvents();
const address: string = "https://github.com/octocat/hello-world/pull/1";

describe("EventSubscription", () => {
  it("covers its own pull request, in any case, with exactly the module's event types", () => {
    const subscription = new EventSubscription("s1", "https://github.com/Octocat/Hello-World/pull/1", types.toReversed(), 10);

    assert.deepEqual([subscription.covers(address), subscription.covers(`${address}0`)], [true, false]);
    assert.equal(new EventSubscription("s1", address, types.slice(1), 10).covers(address), false);
    assert.equal(new EventSubscription("s1", address, [...types.slice(1), "other"], 10).covers(address), false);
  });

  it("is active until its end, and refuses an end it can't read", () => {
    const json = { id: "s1", resource_url: address, event_types: [...types], expires_at: "2027-01-16T08:00:00Z" };
    const end: number = Date.parse(json.expires_at);
    const read = EventSubscription.fromJson(JsonReader.fromValue(json));

    assert.deepEqual([read.isActiveAt(end - 1), read.isActiveAt(end)], [true, false]);
    assert.throws(() => EventSubscription.fromJson(JsonReader.fromValue({ ...json, expires_at: "soon" })), { name: "JsonException", path: "$.expires_at" });
  });
});
