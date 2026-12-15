/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHostEvents, GitNoticedRead, GitReadPace } from "@noldova/git.window";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoticedList } from "../../../src/app/models/noticed-list.ts";
import { NoticeSource } from "../../fixtures/notice-source.fixture.ts";

describe("NoticedList", () => {
  const path: string = "octocat/site";
  let source: NoticeSource;
  let withdraw: () => void;
  let reads: number;
  let list: NoticedList;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    source = new NoticeSource();
    withdraw = GitHostEvents.provide(new FakeWindowPartContext(), source);
    reads = 0;
    list = new NoticedList(new GitNoticedRead("github.com", path, GitReadPace.list, () => true, async () => {
      reads++;
    }));
  });

  afterEach(() => {
    list.stop();
    withdraw();
    vi.useRealTimers();
  });

  it("follows its repository from its first view to its last", () => {
    list.add("github.com", path);
    list.add("github.com", path);
    const both: readonly string[] = source.watched;
    const isLast: readonly boolean[] = [list.remove(), list.remove()];

    expect([both, isLast, source.watched]).toEqual([[path], [false, true], []]);
  });

  it("reads once when a view shows it while its repository is covered already, and not for a further view", async () => {
    list.add("github.com", path);
    await vi.advanceTimersByTimeAsync(1_000);
    const uncovered: number = reads;
    list.remove();
    source.isCovering = true;
    list.add("github.com", path);
    list.add("github.com", path);
    await vi.advanceTimersByTimeAsync(1_000);

    expect([uncovered, reads]).toEqual([0, 1]);
  });
});
