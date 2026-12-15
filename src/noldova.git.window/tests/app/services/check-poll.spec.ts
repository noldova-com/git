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
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { BranchPullRequest, CheckState, HostChanges, HostCheck, HostEventKey, HostEventKind, HostItem, HostReference, ReferenceKind,
  ReferenceState, RepositoryQuery } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckPoll } from "../../../src/app/services/check-poll.ts";
import { GitHostEvents } from "../../../src/app/services/git-host-events.ts";
import { NoticeSource } from "../../fixtures/notice-source.fixture.ts";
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

  it("reads now, then again 20 seconds after an answer with a queued or running check, 60 seconds while the window lacks the focus, and not after a finished one", async () => {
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

  it("after a failed read while a shown check runs, waits the interval or until the failure's rateLimitedUntil, whichever is later, the focus too, and not while none runs", async () => {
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
    await vi.advanceTimersByTimeAsync(9_000_000);

    expect(reads).toEqual([0, 300_000, 320_000, 340_000, 360_000, 380_000]);
  });

  describe("with a repository to follow", () => {
    const place: RepositoryQuery = new RepositoryQuery("github.com", "example-owner/example-repository");
    const head: string = "0123456789abcdef0123456789abcdef01234567";
    const local: string = "89abcdef0123456789abcdef0123456789abcdef";
    const merged: BranchPullRequest = new BranchPullRequest(new HostItem(pullRequest.reference, ReferenceKind.PullRequest, ReferenceState.Merged, pullRequest.title,
      pullRequest.url, null, start, start + 1, 0, pullRequest.changes), []);
    const closed: BranchPullRequest = new BranchPullRequest(new HostItem(pullRequest.reference, ReferenceKind.PullRequest, ReferenceState.Closed, pullRequest.title,
      pullRequest.url, null, start, start + 1, 0, pullRequest.changes), []);
    let source: NoticeSource;
    let withdraw: () => void;

    beforeEach(() => {
      source = new NoticeSource();
      withdraw = GitHostEvents.provide(new FakeWindowPartContext(), source);
    });

    afterEach(() => {
      poll.stop();
      withdraw();
    });

    function follow(commit: string | null = null): void {
      poll.follow(async isFresh => {
        reads.push(Date.now() - start);
        fresh.push(isFresh);
        return failures.shift() ?? null;
      }, () => answer, place, commit);
    }

    function notice(kind: HostEventKind, number: number | null, commit: string | null = null): void {
      source.notice(new HostEventKey("github.com", place.path, kind, number, commit, kind === HostEventKind.Run ? "9" : null, kind === HostEventKind.Issue ? 7 : null));
    }

    async function countAsync(shown: BranchPullRequest | null, commit: string | null, ...notices: readonly (() => void)[]): Promise<readonly number[]> {
      answer = shown;
      const counts: number[] = [];
      for (const tell of notices) {
        follow(commit);
        await vi.advanceTimersByTimeAsync(0);
        const before: number = reads.length;
        tell();
        await vi.advanceTimersByTimeAsync(1_000);
        counts.push(reads.length - before);
        poll.stop();
      }
      return counts;
    }

    it("reads fresh a moment after a notice about the shown pull request, its reviews or its commit's checks, and after none about others", async () => {
      const notices: readonly (() => void)[] = [(): void => notice(HostEventKind.PullRequest, 7), (): void => notice(HostEventKind.PullRequest, 8),
        (): void => notice(HostEventKind.Reviews, 7), (): void => notice(HostEventKind.Reviews, 8), (): void => notice(HostEventKind.Checks, null, head),
        (): void => notice(HostEventKind.Checks, null, local), (): void => notice(HostEventKind.Checks, null), (): void => notice(HostEventKind.Run, null, head),
        (): void => notice(HostEventKind.Issue, null)];

      const counts: readonly (readonly number[])[] = [await countAsync(finished, null, ...notices), await countAsync(finished, local, ...notices),
        await countAsync(null, null, ...notices), await countAsync(merged, null, ...notices), await countAsync(closed, null, ...notices)];

      expect(counts).toEqual([[1, 0, 1, 0, 1, 0, 1, 0, 0], [1, 0, 1, 0, 0, 1, 1, 0, 0], [1, 1, 0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 0, 1, 0, 1, 0, 0],
        [1, 1, 1, 0, 1, 0, 1, 0, 0]]);
      expect(fresh.filter(t => t)).toHaveLength(20);
    });

    it("polls a running check every five minutes while the repository is covered, and at its usual interval once the coverage ends", async () => {
      source.isCovering = true;
      follow();
      await vi.advanceTimersByTimeAsync(610_000);
      source.isCovering = false;
      await vi.advanceTimersByTimeAsync(30_000);

      expect(reads).toEqual([0, 300_000, 600_000, 620_000, 640_000]);
    });

    it("reads after the read under way rather than beside it, and leaves the focus to that read", async () => {
      const ends: (() => void)[] = [];
      answer = finished;
      poll.follow(() => {
        reads.push(Date.now() - start);
        return new Promise(resolve => ends.push(() => resolve(null)));
      }, () => answer, place);
      notice(HostEventKind.PullRequest, 7);
      await vi.advanceTimersByTimeAsync(30_000);
      window.dispatchEvent(new Event("focus"));
      const during: readonly number[] = [...reads];
      ends[0]?.();
      await vi.advanceTimersByTimeAsync(0);
      ends[1]?.();

      expect([during, reads]).toEqual([[0], [0, 30_000]]);
    });

    it("drops a noticed read that still waits for another when it stops", async () => {
      const ends: (() => void)[] = [];
      poll.follow(() => {
        reads.push(Date.now() - start);
        return new Promise(resolve => ends.push(() => resolve(null)));
      }, () => answer, place);
      notice(HostEventKind.PullRequest, 7);
      await vi.advanceTimersByTimeAsync(1_000);
      poll.stop();
      ends[0]?.();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(reads).toEqual([0]);
    });

    it("holds a noticed read until the part is shown, until the element is back in the page, and until the host's rate limit ends", async () => {
      answer = finished;
      source.isCovering = true;
      follow();
      await vi.advanceTimersByTimeAsync(0);
      isShown.set(false);
      TestBed.tick();
      notice(HostEventKind.PullRequest, 7);
      await vi.advanceTimersByTimeAsync(5_000);
      isShown.set(true);
      TestBed.tick();
      element.remove();
      await vi.advanceTimersByTimeAsync(5_000);
      notice(HostEventKind.PullRequest, 7);
      await vi.advanceTimersByTimeAsync(1_000);
      document.body.append(element);
      failures.push(new RuntimeRequestException(FailureCode.Unavailable, "Rate limited.", { rateLimitedUntil: start + 100_000 }));
      await vi.advanceTimersByTimeAsync(29_000);
      notice(HostEventKind.PullRequest, 7);
      await vi.advanceTimersByTimeAsync(200_000);

      expect(reads).toEqual([0, 5_000, 30_250, 100_000]);
    });
  });
});
