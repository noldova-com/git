/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { describe, it, onTestFinished, vi } from "vitest";

import { GitHubRateLimitedException } from "../../src/exceptions/github-rate-limited.exception.ts";

describe("GitHubRateLimitedException", () => {
  it("names when the limit ends in its message and its details, or a minute from now when GitHub names no time, and whether all of the token's requests share it", () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const read = (exception: GitHubRateLimitedException): readonly unknown[] => [exception instanceof MethodFailureException, exception.until, exception.isShared,
      exception.failure.code, exception.failure.message, exception.failure.details];

    assert.deepEqual([read(new GitHubRateLimitedException(1_800_003_600_000, false)), read(new GitHubRateLimitedException(null, true))], [
      [true, 1_800_003_600_000, false, FailureCode.Unavailable, "GitHub's rate limit for this account is used up until 2027-01-15T09:00:00.000Z.",
        { rateLimitedUntil: 1_800_003_600_000 }],
      [true, 1_800_000_060_000, true, FailureCode.Unavailable, "GitHub's rate limit for this account is used up until 2027-01-15T08:01:00.000Z.",
        { rateLimitedUntil: 1_800_000_060_000 }]
    ]);
  });
});
