/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createEnvironmentInjector, ElementRef, EnvironmentInjector, runInInjectionContext, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException, type WindowException, WindowPartTokens } from "@noldova/desktop.window";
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
  const start: number = 1_800_000_000_000;
  const element: HTMLElement = document.createElement("div");
  const isShown: WritableSignal<boolean> = signal<boolean>(true);
  const reads: number[] = [];
  const fresh: boolean[] = [];
  const failures: (WindowException | null)[] = [];
  let answer: BranchPullRequest | null = running;
  let injector: EnvironmentInjector;
  let poll: CheckPoll;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: start });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    document.body.append(element);
    injector = createEnvironmentInjector([{ provide: ElementRef, useValue: new ElementRef(element) }, { provide: WindowPartTokens.shown, useValue: isShown }],
      TestBed.inject(EnvironmentInjector));
    poll = runInInjectionContext(injector, () => new CheckPoll());
  });

  afterEach(() => {
    if (!injector.destroyed)
      injector.destroy();
    element.remove();
    isShown.set(true);
    answer = running;
    reads.splice(0);
    fresh.splice(0);
    failures.splice(0);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reads now, then again 20 seconds after an answer with a queued or running check, 60 seconds while the window lacks the focus, and no more after a finished one until it has the focus", async () => {
    poll.follow(async isFresh => {
      reads.push(Date.now() - start);
      fresh.push(isFresh);
      return null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(0);
    answer = queued;
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(20_000);
    answer = finished;
    await vi.advanceTimersByTimeAsync(660_000);

    expect([reads, fresh]).toEqual([[0, 20_000, 80_000], [false, true, true]]);
  });

  it("waits another interval while the element is out of the page, and reads once it is back", async () => {
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(0);
    element.remove();
    await vi.advanceTimersByTimeAsync(30_000);
    document.body.append(element);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(reads).toEqual([0, 40_000]);
  });

  it("holds a read that comes due while the part is hidden, and the window's focus, until the part is shown again, then goes on", async () => {
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(0);
    isShown.set(false);
    TestBed.tick();
    isShown.set(true);
    TestBed.tick();
    isShown.set(false);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(50_000);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(50_000);
    isShown.set(true);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(20_000);

    expect(reads).toEqual([0, 100_000, 120_000]);
  });

  it("reads on the window's focus only once 20 seconds have passed since the last read, and not without a read to run, after it stops or once destroyed", async () => {
    window.dispatchEvent(new Event("focus"));
    answer = finished;
    poll.follow(async isFresh => {
      reads.push(Date.now() - start);
      fresh.push(isFresh);
      return null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(19_999);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1);
    window.dispatchEvent(new Event("focus"));
    answer = running;
    poll.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event("focus"));
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return null;
    }, () => answer);
    injector.destroy();
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event("focus"));

    expect([reads, fresh]).toEqual([[0, 20_000, 80_000], [false, true]]);
  });

  it("reads fresh at once when refreshed, with no check running, and not before it has a read or after it stops", async () => {
    answer = finished;
    poll.refresh();
    poll.follow(async isFresh => {
      reads.push(Date.now() - start);
      fresh.push(isFresh);
      return null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(1_000);
    poll.refresh();
    await vi.advanceTimersByTimeAsync(1_000);
    poll.stop();
    poll.refresh();
    await vi.advanceTimersByTimeAsync(60_000);

    expect([reads, fresh]).toEqual([[0, 1_000], [false, true]]);
  });

  it("reads once more after a read that was running when it was refreshed, however often, and not when that read was left", async () => {
    answer = finished;
    const releases: (() => void)[] = [];
    const readAsync = (): Promise<null> => {
      reads.push(Date.now() - start);
      return new Promise<null>(resolve => releases.push(() => resolve(null)));
    };
    poll.follow(readAsync, () => answer);
    poll.refresh();
    poll.refresh();
    await vi.advanceTimersByTimeAsync(1_000);
    releases.shift()?.();
    await vi.advanceTimersByTimeAsync(1_000);
    releases.shift()?.();
    await vi.advanceTimersByTimeAsync(1_000);
    poll.refresh();
    poll.refresh();
    poll.follow(readAsync, () => answer);
    for (const release of releases.splice(0))
      release();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(reads).toEqual([0, 1_000, 3_000, 3_000]);
  });

  it("holds a refresh while the part is hidden until it is shown, and one while a rate limit holds until its end", async () => {
    answer = finished;
    failures.push(null, new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: start + 90_000 }));
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return failures.shift() ?? null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(0);
    isShown.set(false);
    TestBed.tick();
    poll.refresh();
    await vi.advanceTimersByTimeAsync(30_000);
    isShown.set(true);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(10_000);
    poll.refresh();
    await vi.advanceTimersByTimeAsync(100_000);

    expect(reads).toEqual([0, 30_000, 90_000]);
  });

  it("after a failed read while a shown check runs, waits the interval or until the failure's rateLimitedUntil, whichever is later, the focus too, and once none runs still not before that time", async () => {
    failures.push(new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: start + 300_000 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: start + 301_000 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: 1.5 }),
      new RuntimeRequestException(FailureCode.Unavailable, "Unavailable."), new WindowFailure("No answer."),
      new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: start + 9_000_000 }));
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return failures.shift() ?? null;
    }, () => answer);
    await vi.advanceTimersByTimeAsync(100_000);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(270_000);
    answer = finished;
    await vi.advanceTimersByTimeAsync(8_700_000);

    expect(reads).toEqual([0, 300_000, 320_000, 340_000, 360_000, 380_000, 9_000_000]);
  });

  it("reads again every 3 minutes with no check running, only while the window has the focus, the part is shown, its element is in the page and no event tells of changes", async () => {
    let isLive = false;
    answer = null;
    poll.follow(async () => {
      reads.push(Date.now() - start);
      return null;
    }, () => answer, () => isLive);
    await vi.advanceTimersByTimeAsync(180_000);
    answer = finished;
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(300_000);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    window.dispatchEvent(new Event("focus"));
    isLive = true;
    await vi.advanceTimersByTimeAsync(180_000);
    isLive = false;
    element.remove();
    await vi.advanceTimersByTimeAsync(180_000);
    document.body.append(element);
    await vi.advanceTimersByTimeAsync(180_000);
    isShown.set(false);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(200_000);
    isShown.set(true);
    TestBed.tick();

    expect(reads).toEqual([0, 180_000, 480_000, 1_020_000, 1_220_000]);
  });

  it("follows a read for as long as its reader says so, and asks for a fresh one after the first", async () => {
    let isPending = true;
    poll.followWhile(async isFresh => {
      reads.push(Date.now() - start);
      fresh.push(isFresh);
      return null;
    }, () => isPending);
    await vi.advanceTimersByTimeAsync(20_000);
    isPending = false;
    await vi.advanceTimersByTimeAsync(600_000);

    expect([reads, fresh]).toEqual([[0, 20_000, 40_000], [false, true, true]]);
  });
});
