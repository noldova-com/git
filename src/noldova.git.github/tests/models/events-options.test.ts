/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { GitHubNames } from "@noldova/git.github.protocol";
import { describe, it } from "vitest";

import { EventsOptions } from "../../src/models/events-options.ts";

describe("EventsOptions", () => {
  it("is on only with both the events app's client id and the relay's address", () => {
    const options: readonly EventsOptions[] = [new EventsOptions("Iv23liEventsApp", "wss://events.example.com/live"), new EventsOptions("Iv23liEventsApp", ""),
      new EventsOptions("", "wss://events.example.com/live"), new EventsOptions("", "")];

    assert.deepEqual(options.map(t => t.isOn), [true, false, false, false]);
  });

  it("ships with the protocol's client id and address", () => {
    assert.deepEqual([EventsOptions.shipped.clientId, EventsOptions.shipped.relayAddress], [GitHubNames.eventsClientId, GitHubNames.eventsRelayAddress]);
  });
});
