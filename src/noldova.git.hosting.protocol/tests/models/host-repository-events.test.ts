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
    for (const events of [new HostRepositoryEvents([event], "place-1"), new HostRepositoryEvents([], "place-2", true), HostRepositoryEvents.signedOut(),
      HostRepositoryEvents.unseen()])
      assert.deepEqual(HostRepositoryEvents.fromJson(JSON.parse(JSON.stringify(events.toJson()))), events);
  });

  it("refuses events without the place they reach, over 100 of them, a place while nothing was read, and one that is blank or too long", () => {
    assert.throws(() => new HostRepositoryEvents([event], null, false, false), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostRepositoryEvents(Array.from({ length: 101 }, () => event), "place-1"), { name: "HostingArgumentException", parameterName: "rows" });
    assert.throws(() => new HostRepositoryEvents([], null), { name: "HostingArgumentException", parameterName: "until" });
    assert.throws(() => new HostRepositoryEvents([], "place-1", false, false), { name: "HostingArgumentException", parameterName: "until" });
    for (const until of [" ", "a".repeat(100_001)])
      assert.throws(() => new HostRepositoryEvents([], until), { name: "HostingArgumentException", parameterName: "until" });
    for (const [rows, until] of [[[event], "place-1"], [[], null]] as const)
      assert.throws(() => new HostRepositoryEvents(rows, until, true, false), { name: "HostingArgumentException" });
    assert.throws(() => new HostRepositoryEvents([event], "place-1", true), { name: "HostingArgumentException", parameterName: "isRestarted" });
    assert.throws(() => new HostRepositoryEvents([], null, false, false, false), { name: "HostingArgumentException", parameterName: "isVisible" });
  });

  it("refuses a blank id, a number or a time that isn't above zero and an unknown field", () => {
    assert.throws(() => new HostRepositoryEvent(" ", 7, true, 1, true, false, true), { parameterName: "id" });
    assert.throws(() => new HostRepositoryEvent("a", 0, true, 1, true, false, true), { parameterName: "number" });
    assert.throws(() => new HostRepositoryEvent("a", 7, true, 0, true, false, true), { parameterName: "happenedAt" });
    assert.throws(() => HostRepositoryEvent.fromJson({ ...event.toJson(), title: "Hello" }), { name: "HostingFieldException" });
  });
});
