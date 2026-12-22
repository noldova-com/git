/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { JsonReader } from "@noldova/context.json";
import { describe, it, vi } from "vitest";

import { EventSubscription } from "../../src/models/event-subscription.ts";
import { EventSubscriptionList } from "../../src/models/event-subscription-list.ts";

const json = { id: "s1", resource_url: "https://github.com/octocat/hello-world/pull/1", event_types: ["other"], expires_at: "2027-01-16T08:00:00Z" };

describe("EventSubscriptionList", () => {
  it("reads each subscription and counts those it can't read", () => {
    const list = EventSubscriptionList.fromJson(JsonReader.fromValue({ subscriptions: [{ ...json, id: 1 }, json, { ...json, expires_at: "soon" }, { ...json, id: "s2" }] }));

    assert.deepEqual([list.subscriptions.map(t => t.id), list.unreadable], [["s1", "s2"], 2]);
  });

  it("refuses an answer without a list and passes on any other failure", () => {
    assert.throws(() => EventSubscriptionList.fromJson(JsonReader.fromValue({})), { name: "JsonException" });
    const read = vi.spyOn(EventSubscription, "fromJson").mockImplementation(() => {
      throw new RangeError("broken");
    });

    assert.throws(() => EventSubscriptionList.fromJson(JsonReader.fromValue({ subscriptions: [json] })), RangeError);
    read.mockRestore();
  });
});
