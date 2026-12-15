/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { HostEventKey, HostEventKind } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GitReadPace } from "../../../src/app/models/git-read-pace.ts";
import { GitHostEvents } from "../../../src/app/services/git-host-events.ts";
import { GitNoticedRead } from "../../../src/app/services/git-noticed-read.ts";
import { NoticeSource } from "../../fixtures/notice-source.fixture.ts";

class StartedRead {
  public readonly at: number;
  public readonly isNamed: boolean;

  public constructor(at: number, isNamed: boolean) {
    this.at = at;
    this.isNamed = isNamed;
  }
}

describe("GitNoticedRead", () => {
  const start: number = 1_800_000_000_000;
  const path: string = "octocat/hello-world";
  const issue: HostEventKey = new HostEventKey("github.com", path, HostEventKind.Issue, null, null, null, 7);
  const checks: HostEventKey = new HostEventKey("github.com", path, HostEventKind.Checks, null, null);
  const reads: StartedRead[] = [];
  let length: number = 0;
  let source: NoticeSource;
  let withdraw: () => void;
  let noticed: GitNoticedRead;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: start });
    length = 0;
    source = new NoticeSource();
    withdraw = GitHostEvents.provide(new FakeWindowPartContext(), source);
    noticed = new GitNoticedRead("github.com", path, new GitReadPace(2, 10_000), t => t.kind === HostEventKind.Issue, async isNamed => {
      reads.push(new StartedRead(Date.now() - start, isNamed));
      if (length > 0)
        await new Promise<void>(resolve => setTimeout(resolve, length));
    });
    noticed.start();
  });

  afterEach(() => {
    noticed.stop();
    withdraw();
    reads.splice(0);
    vi.useRealTimers();
  });

  it("joins the notices of a quarter second into one read, and passes over those that aren't about what it reads", async () => {
    source.notice(checks);
    await vi.advanceTimersByTimeAsync(1_000);
    source.notice(issue);
    await vi.advanceTimersByTimeAsync(200);
    source.notice(issue);
    source.notice(checks);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(reads).toEqual([new StartedRead(1_250, true)]);
  });

  it("runs one read at a time, with a single one after it for all that was noticed meanwhile", async () => {
    length = 3_000;
    source.notice(issue);
    await vi.advanceTimersByTimeAsync(1_000);
    source.notice(issue);
    source.notice(issue);
    await vi.advanceTimersByTimeAsync(9_000);

    expect(reads).toEqual([new StartedRead(250, true), new StartedRead(3_500, true)]);
  });

  it("waits with the next read once the pace's reads have started within its time", async () => {
    for (let count: number = 0; count < 12; count++) {
      source.notice(issue);
      await vi.advanceTimersByTimeAsync(1_000);
    }

    expect(reads.map(t => t.at)).toEqual([250, 1_250, 10_250, 11_250]);
  });

  it("reads once the repository is covered, saying no notice asked for it, and tells whether it is covered", async () => {
    const before: boolean = noticed.isCovered;
    source.cover(path);
    await vi.advanceTimersByTimeAsync(250);
    source.cover(path);
    source.notice(issue);
    await vi.advanceTimersByTimeAsync(250);

    expect([before, noticed.isCovered, reads]).toEqual([false, true, [new StartedRead(250, false), new StartedRead(500, true)]]);
  });

  it("drops the read that waits, and the one owed after a running read, when it stops", async () => {
    source.notice(issue);
    noticed.stop();
    await vi.advanceTimersByTimeAsync(1_000);
    const watched: readonly string[] = source.watched;
    length = 2_000;
    noticed.start();
    source.notice(issue);
    await vi.advanceTimersByTimeAsync(500);
    source.notice(issue);
    noticed.stop();
    await vi.advanceTimersByTimeAsync(10_000);

    expect([watched, reads]).toEqual([[], [new StartedRead(1_250, true)]]);
  });
});
