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
import { GitHubException } from "../../src/exceptions/github.exception.ts";

describe("EventsRefusedException", () => {
  it("names why GitHub's events can't be followed, and how long to wait when that is known", () => {
    const failure = new EventsRefusedException(EventsRefusal.Full, 600_000);

    assert.ok(failure instanceof GitHubException);
    assert.deepEqual([failure.name, failure.refusal, failure.retryAfter, failure.message],
      ["EventsRefusedException", "Full", 600_000, "GitHub's events can't be followed: Full."]);
    assert.equal(new EventsRefusedException(EventsRefusal.Unavailable).retryAfter, null);
  });
});
