/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException, type WindowException } from "@noldova/desktop.window";
import { BranchPullRequest, CheckState, HostChanges, HostCheck, HostItem, HostReference, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckPoll } from "../../../src/app/services/check-poll.ts";
import { WindowFailure } from "../../fixtures/window-failure.fixture.ts";

const pullRequest: HostItem = new HostItem(new HostReference("git-github", "example-owner", "example-repository", 7), ReferenceKind.PullRequest,
  ReferenceState.Open, "Sample pull request title", "https://github.com/example-owner/example-repository/pull/7", null, 1_800_000_000_000, null, 0,
  new HostChanges(1, 0, 1, "feature/readme", "main", "0123456789abcdef0123456789abcdef01234567"));
const running: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Linux x64", CheckState.Succeeded, null),
  new HostCheck("macOS arm64", CheckState.Running, null)]);
const queued: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Pages", CheckState.Queued, null)]);
const finished: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Linux x64", CheckState.Failed, null),
  new HostCheck("Lint", CheckState.Neutral, null)]);

describe("CheckPoll", () => {
  const element: HTMLElement = document.createElement("div");
  const reads: number[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 1_800_000_000_000 });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    document.body.append(element);
  });

  afterEach(() => {
    element.remove();
    reads.splice(0);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reads again 20 seconds after an answer with a queued or running check, 60 seconds while the window lacks the focus, and not after a finished one", () => {
    const poll: CheckPoll = new CheckPoll(element);
    poll.follow(() => reads.push(Date.now()));

    poll.reading();
    poll.answered(running);
    vi.advanceTimersByTime(20_000);
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    poll.reading();
    poll.answered(queued);
    vi.advanceTimersByTime(60_000);
    poll.reading();
    poll.answered(finished);
    vi.advanceTimersByTime(600_000);
    poll.dispose();

    expect(reads).toEqual([1_800_000_020_000, 1_800_000_080_000]);
  });

  it("waits another interval while the element is out of the page, and reads once it is back", () => {
    const poll: CheckPoll = new CheckPoll(element);
    poll.follow(() => reads.push(Date.now()));

    element.remove();
    poll.reading();
    poll.answered(running);
    vi.advanceTimersByTime(30_000);
    document.body.append(element);
    vi.advanceTimersByTime(30_000);
    poll.dispose();

    expect(reads).toEqual([1_800_000_040_000]);
  });

  it("reads on the window's focus only once 20 seconds have passed since the last read, and not without a read to run, after it stops or once disposed", () => {
    const poll: CheckPoll = new CheckPoll(element);
    window.dispatchEvent(new Event("focus"));
    poll.follow(() => reads.push(Date.now()));

    poll.reading();
    vi.advanceTimersByTime(19_999);
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(1);
    window.dispatchEvent(new Event("focus"));
    poll.reading();
    poll.answered(running);
    poll.stop();
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("focus"));
    poll.follow(() => reads.push(Date.now()));
    poll.dispose();
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("focus"));

    expect(reads).toEqual([1_800_000_020_000]);
  });

  it("after a failed read while a shown check runs, waits the interval or until the failure's rateLimitedUntil, whichever is later, and not while none runs", () => {
    const poll: CheckPoll = new CheckPoll(element);
    poll.follow(() => reads.push(Date.now()));
    const failures: readonly WindowException[] = [
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: 1_800_000_300_000 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: 1_800_000_301_000 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: 1.5 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Unavailable."),
      new WindowFailure("No answer.")
    ];
    const waits: number[] = [];

    for (const error of failures) {
      const from: number = Date.now();
      poll.reading();
      poll.failed(running, error);
      vi.advanceTimersByTime(400_000);
      waits.push((reads.at(-1) ?? 0) - from);
    }
    poll.reading();
    poll.failed(finished, new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: 1_800_009_000_000 }));
    vi.advanceTimersByTime(9_000_000);
    poll.dispose();

    expect([waits, reads.length]).toEqual([[300_000, 20_000, 20_000, 20_000, 20_000], 5]);
  });
});
