/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { EventsRefusal } from "../../src/enums/events-refusal.ts";
import { EventsRefusedException } from "../../src/exceptions/events-refused.exception.ts";
import { LiveState } from "../../src/services/live-state.ts";

const on: string = "Live updates from GitHub: on.";
const full: string = "Live updates from GitHub: no free place for more pull requests, so the others are read on a timer.";
const refused: string = "Live updates from GitHub: refused, so pull requests are read on a timer. GitHub's answer: HTTP 403";
const unanswered: string = "Live updates from GitHub: GitHub didn't answer, so pull requests are read on a timer.";

describe("LiveState", () => {
  it("writes a line only when the state changes, and is on again once no pull request is refused any more", () => {
    const lines: string[] = [];
    const state = new LiveState(t => void lines.push(t));

    state.opened("a");
    state.opened("b");
    state.refuse("a", new EventsRefusedException(EventsRefusal.NotEnabled, null, "HTTP 403"));
    state.refuse("b", new EventsRefusedException(EventsRefusal.NotEnabled, null, "HTTP 403"));
    state.opened("b");
    const held: number = lines.length;
    state.opened("a");
    state.refuse("c", new EventsRefusedException(EventsRefusal.Full));
    state.opened("a");
    state.leave("c");
    state.opened("a");
    state.refuse("a", new EventsRefusedException(EventsRefusal.Unavailable));

    assert.deepEqual([held, lines], [2, [on, refused, on, full, on, unanswered]]);
  });

  it("says nothing of a sign-out or of a pull request GitHub doesn't know", () => {
    const lines: string[] = [];
    const state = new LiveState(t => void lines.push(t));

    state.refuse("a", new EventsRefusedException(EventsRefusal.SignedOut, null, "HTTP 401"));
    state.refuse("b", new EventsRefusedException(EventsRefusal.Missing, null, "HTTP 404"));
    state.opened("c");

    assert.deepEqual(lines, [on]);
  });
});
