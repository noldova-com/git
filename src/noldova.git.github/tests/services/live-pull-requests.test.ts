/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostReference, type HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { LivePullRequests } from "../../src/services/live-pull-requests.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";
import { FakeToken, linesOf } from "../fixtures/fake-github.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";

const headChanged: string = "event: com.github.pull_request.head.changed.v1\ndata: {}\n\n";

class LiveSetup {
  public readonly github: FakeEvents = new FakeEvents();
  public readonly tokens: FakeToken = new FakeToken();
  public readonly log: FakeModuleLog = new FakeModuleLog();
  public readonly changed: string[] = [];
  public readonly lives: string[] = [];
  public readonly api: GitHubApi = new GitHubApi(this.github.fetch);
  public readonly live: LivePullRequests = new LivePullRequests(new GitHubEvents(this.github.fetch), this.api, this.tokens, this.log,
    (connection, window, t) => void this.changed.push(LiveSetup.lineOf(connection, window, t)),
    (connection, window, t) => void this.lives.push(LiveSetup.lineOf(connection, window, t)));

  public constructor() {
    this.log.allow("write");
  }

  public follow(numbers: readonly number[], window: number = 1, follower: string = "panel", connection: number = 1): readonly number[] {
    return this.live.follow(connection, window, new PullRequestFollow(follower, numbers.map(t => new HostReference("git-github", "octocat", "hello-world", t))))
      .references.map(t => t.number);
  }

  public clear(): void {
    this.changed.length = 0;
    this.lives.length = 0;
    this.github.requests.length = 0;
  }

  private static lineOf(connection: number, window: number | null, list: HostReferenceList): string {
    return `${connection}/${window}: ${list.references.map(t => t.number).join(" ")}`;
  }
}

describe("LivePullRequests", () => {
  beforeEach(() => {
    MockClock.use(1_800_000_000_000);
    vi.spyOn(Math, "random").mockReturnValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps one stream for a pull request two windows show, and tells each window only of its own", async () => {
    const setup = new LiveSetup();
    const before = setup.follow([1, 2]);
    setup.follow([2, 3], 2);
    setup.follow([2], 2, "card");
    await vi.advanceTimersByTimeAsync(12_000);
    const after = setup.follow([1, 2]);
    const first = [setup.changed.splice(0), setup.lives.splice(0)];

    await setup.github.sendAsync("s2", headChanged + headChanged);
    await setup.github.sendAsync("s1", headChanged);
    const early: number = setup.changed.length;
    await vi.advanceTimersByTimeAsync(1_000);
    setup.live.dispose();

    assert.deepEqual([before, after, setup.github.count("create"), setup.github.count("open")], [[], [1, 2], 3, 3]);
    assert.deepEqual(first.map(t => t.toSorted()), [["1/1: 1 2", "1/2: 2 3"], ["1/1: 1 2", "1/2: 2 3"]]);
    assert.deepEqual([early, setup.changed.toSorted(), setup.lives], [0, ["1/1: 1 2", "1/2: 2"], []]);
    assert.deepEqual(setup.github.tokens, new Set(["Bearer gho_token"]));
  });

  it("has GitHub asked again for the repository's kept answers once something happened", async () => {
    const setup = new LiveSetup();
    const outdate = vi.spyOn(setup.api, "outdate");
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(0);
    await setup.github.sendAsync("s1", "event: other\n\n: ping\n\n");
    const connected: number = outdate.mock.calls.length;
    await setup.github.sendAsync("s1", headChanged);
    setup.live.dispose();

    assert.deepEqual([connected, outdate.mock.calls], [1, [["github.com", "/repos/octocat/hello-world"], ["github.com", "/repos/octocat/hello-world"]]]);
  });

  it("stays live over a short break, says so once a longer one isn't, and tells of a change after each connection", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.clear();

    await setup.github.sendAsync("s1", ": ping\n\n");
    await setup.github.endAsync("s1");
    await vi.advanceTimersByTimeAsync(12_000);
    const short = [setup.changed.splice(0), setup.lives.splice(0), setup.github.requests.splice(0)];
    await setup.github.sendAsync("s1", ": ping\n\n");
    for (let count = 0; count < 3; count++)
      setup.github.refuse("open", 500);
    await setup.github.endAsync("s1");
    await vi.advanceTimersByTimeAsync(12_000);
    const isLive = setup.follow([1]);
    await vi.advanceTimersByTimeAsync(8_000);
    const lost = [setup.changed.splice(0), setup.lives.splice(0)];
    await vi.advanceTimersByTimeAsync(24_000);
    setup.live.dispose();

    assert.deepEqual(short, [["1/1: 1"], [], ["open s1"]]);
    assert.deepEqual([isLive, lost, setup.changed, setup.lives], [[], [[], ["1/1: "]], ["1/1: 1"], ["1/1: 1"]]);
  });

  it("opens the stream again after 45 seconds without a sign of life", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(40_000);
    await setup.github.sendAsync("s1", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(44_999);
    const before: number = setup.github.count("open");
    await vi.advanceTimersByTimeAsync(3_000);
    setup.live.dispose();

    assert.deepEqual([before, setup.github.count("open")], [1, 2]);
  });

  it("opens the same subscription when GitHub asks to reconnect, and a new one when it ended, is gone or says something unreadable", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(0);
    setup.clear();

    await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {\"data\":{\"outcome\":\"reconnect\"}}\n\n");
    await vi.advanceTimersByTimeAsync(2_000);
    setup.github.subscriptions.splice(0, 1, { ...setup.github.add("https://github.com/octocat/hello-world/pull/9"), id: "s9" });
    await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\",\"reason\":\"expired\"}\n\n");
    await vi.advanceTimersByTimeAsync(2_000);
    await setup.github.sendAsync("s3", "event: github.stream.end\ndata: ?\n\n");
    setup.github.refuse("open", 404);
    await vi.advanceTimersByTimeAsync(8_000);
    setup.live.dispose();

    assert.deepEqual(setup.github.requests, ["open s1", "create octocat/hello-world/pull/1", "open s3", "create octocat/hello-world/pull/1", "open s4",
      "create octocat/hello-world/pull/1", "open s5"]);
  });

  it("follows 50, the first of each view before the others and those it follows before new ones", async () => {
    const setup = new LiveSetup();
    const many: readonly number[] = Array.from({ length: 60 }, (_t, i) => i + 1);
    setup.follow(many);
    await vi.advanceTimersByTimeAsync(60_000);
    const first = setup.follow(many);
    setup.follow([70, 71], 1, "card");
    await vi.advanceTimersByTimeAsync(5_000);
    const second = setup.follow(many.toReversed());
    const card = setup.follow([70, 71], 1, "card");
    setup.live.dispose();

    assert.deepEqual(first, many.slice(0, 50));
    assert.deepEqual([second.length, second.every(t => t <= 50), card], [48, true, [70]]);
    assert.equal(setup.github.streams.size, 0);
  });

  it("keeps a pull request nothing shows any more for two minutes, for one that comes back, and never deletes its subscription", async () => {
    const setup = new LiveSetup();
    setup.follow([1, 2]);
    await vi.advanceTimersByTimeAsync(12_000);
    setup.follow([2]);
    await vi.advanceTimersByTimeAsync(60_000);
    setup.follow([]);
    await setup.github.sendAsync("s2", ": ping\n\n");
    const back = setup.follow([1]);
    await setup.github.sendAsync("s1", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(30_000);
    await setup.github.sendAsync("s1", ": ping\n\n");
    await setup.github.sendAsync("s2", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(30_000);
    await setup.github.sendAsync("s1", ": ping\n\n");
    await setup.github.sendAsync("s2", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(30_000);
    await setup.github.sendAsync("s1", ": ping\n\n");
    await setup.github.sendAsync("s2", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(29_999);
    const before = [...setup.github.streams.keys()];
    await vi.advanceTimersByTimeAsync(1);
    const after = [...setup.github.streams.keys()];
    setup.live.dispose();

    assert.deepEqual([back, before.toSorted(), after], [[1], ["s1", "s2"], ["s1"]]);
    assert.equal(setup.github.count("create"), 2);
  });

  it("lets go of what a closed window showed, and of every window's when the connection ends", async () => {
    const setup = new LiveSetup();
    setup.follow([1], 1);
    setup.follow([2], 2);
    setup.follow([3], 3, "panel", 2);
    await vi.advanceTimersByTimeAsync(12_000);
    setup.clear();

    setup.live.release(1, 1);
    await setup.github.sendAsync("s1", headChanged);
    await setup.github.sendAsync("s2", headChanged);
    await vi.advanceTimersByTimeAsync(1_000);
    const one = setup.changed.splice(0);
    setup.live.release(1, null);
    await setup.github.sendAsync("s2", headChanged);
    await setup.github.sendAsync("s3", headChanged);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.live.dispose();

    assert.deepEqual([one, setup.changed], [["1/2: 2"], ["2/3: 3"]]);
  });

  it("reports a refused token, follows nothing while signed out, and starts again with the next sign-in", async () => {
    const setup = new LiveSetup();
    setup.github.refuse("list", 401);
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(0);
    setup.tokens.answer("token", null);
    setup.live.signInsChanged();
    await vi.advanceTimersByTimeAsync(600_000);
    const signedOut = [setup.tokens.refused, setup.github.requests.splice(0)];
    setup.tokens.answer("token", "gho_next");
    setup.live.signInsChanged();
    await vi.advanceTimersByTimeAsync(10_000);
    const live = setup.follow([1]);
    setup.tokens.answer("token", null);
    setup.live.signInsChanged();
    const after = setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.live.signInsChanged();
    setup.live.dispose();

    assert.deepEqual(signedOut, [["gho_token"], ["list"]]);
    assert.deepEqual([live, after, setup.github.requests, setup.lives.at(-1)], [[1], [], ["list", "create octocat/hello-world/pull/1", "open s1"], "1/1: "]);
    assert.ok(setup.github.tokens.has("Bearer gho_next"));
  });

  it("keeps the same streams when the sign-ins changed but its account is still signed in", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.clear();

    setup.live.signInsChanged();
    await setup.github.sendAsync("s1", ": ping\n\n");
    await vi.advanceTimersByTimeAsync(10_000);
    const live = setup.follow([1]);
    setup.live.dispose();

    assert.deepEqual([live, setup.github.requests, setup.lives], [[1], [], []]);
  });

  it("logs a failure of its own while it reads why a stream ended", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    vi.spyOn(JsonReader, "parse").mockImplementation(() => {
      throw new RangeError("broken");
    });

    await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {}\n\n");
    await vi.advanceTimersByTimeAsync(0);
    const live = setup.follow([1]);
    setup.live.dispose();

    assert.deepEqual([live, linesOf(setup.log)], [[], ["Following a pull request's events stopped on an unexpected failure: RangeError: broken"]]);
  });

  it("logs a failure of its own and leaves that pull request to the timer", async () => {
    const setup = new LiveSetup();
    const defect: RangeError = new RangeError("broken");
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.github.streams.get("s1")?.error(defect);
    await vi.advanceTimersByTimeAsync(0);
    const live = setup.follow([1]);
    const refused = vi.spyOn(setup.tokens, "tokenForAsync").mockRejectedValue(defect);
    setup.follow([1, 2]);
    setup.follow([1, 3]);
    await vi.advanceTimersByTimeAsync(0);
    setup.live.dispose();

    assert.deepEqual([live, refused.mock.calls.length], [[], 2]);
    assert.deepEqual(new Set(linesOf(setup.log)), new Set(["Following a pull request's events stopped on an unexpected failure: RangeError: broken"]));
  });
});
