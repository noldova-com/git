/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostRepositoryEvent, HostRepositoryEvents } from "../../src/api/index.ts";

const event = new HostRepositoryEvent("item-7", 7, true, 1_790_000_000_000, true, false, true);

describe("HostRepositoryEvents", () => {
  it("returns each answer as JSON that reads back the same", () => {
    for (const events of [new HostRepositoryEvents([event], event.happenedAt), new HostRepositoryEvents([], 0), HostRepositoryEvents.signedOut(),
      HostRepositoryEvents.unseen()])
      assert.deepEqual(HostRepositoryEvents.fromJson(JSON.parse(JSON.stringify(events.toJson()))), events);
  });

  it("refuses events without the time they reach, over 100 of them, and a time while nothing was read", () => {
    assert.throws(() => new HostRepositoryEvents([event], null, false), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostRepositoryEvents(Array.from({ length: 101 }, () => event), 1), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostRepositoryEvents([], null), { name: "HostingArgumentException", parameterName: "until" });
    assert.throws(() => new HostRepositoryEvents([], 1, false), { name: "HostingArgumentException", parameterName: "until" });
    assert.throws(() => new HostRepositoryEvents([], null, false, false), { name: "HostingArgumentException", parameterName: "isVisible" });
  });

  it("refuses a blank id, a number or a time that isn't above zero and an unknown field", () => {
    assert.throws(() => new HostRepositoryEvent(" ", 7, true, 1, true, false, true), { parameterName: "id" });
    assert.throws(() => new HostRepositoryEvent("a", 0, true, 1, true, false, true), { parameterName: "number" });
    assert.throws(() => new HostRepositoryEvent("a", 7, true, 0, true, false, true), { parameterName: "happenedAt" });
    assert.throws(() => HostRepositoryEvent.fromJson({ ...event.toJson(), title: "Hello" }), { name: "HostingFieldException" });
  });
});
