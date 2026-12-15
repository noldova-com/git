/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it } from "vitest";

import { GitProvidedHostEvents } from "../../../src/app/models/git-provided-host-events.ts";
import { NoticeSource } from "../../fixtures/notice-source.fixture.ts";

describe("GitProvidedHostEvents", () => {
  it("holds a host module's events and the context they were given by", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const events: NoticeSource = new NoticeSource();
    const value: GitProvidedHostEvents = new GitProvidedHostEvents(context, events);

    expect([value.context, value.events]).toEqual([context, events]);
  });
});
