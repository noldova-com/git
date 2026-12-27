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

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { GitHubReferences } from "../../src/services/github-references.ts";
import { LivePullRequests } from "../../src/services/live-pull-requests.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";
import { FakeToken, linesOf } from "../fixtures/fake-github.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";
import { RefusedRequest } from "../fixtures/refused-request.fixture.ts";

const on: string = "Live updates from GitHub: on.";
const full: string = "Live updates from GitHub: no free place for more pull requests, so the others are read on a timer.";
const headChanged: string = "event: com.github.pull_request.head.changed.v1\ndata: {}\n\n";

class LiveSetup {
  public readonly github: FakeEvents = new FakeEvents();
  public readonly tokens: FakeToken = new FakeToken();
  public readonly log: FakeModuleLog = new FakeModuleLog();
  public readonly changed: string[] = [];
  public readonly lives: string[] = [];
  public readonly api: GitHubApi = new GitHubApi(this.github.fetch);
  public readonly references: GitHubReferences = new GitHubReferences(this.api, this.tokens);
  public readonly live: LivePullRequests = new LivePullRequests(new GitHubEvents(this.github.fetch), this.api, this.tokens, this.references, this.log,
    (connection, window, t) => void this.changed.push(LiveSetup.lineOf(connection, window, t)),
    (connection, window, t) => void this.lives.push(LiveSetup.lineOf(connection, window, t)));

  public constructor() {
    this.log.allow("write");
  }

  public static full(taken: number = 75): LiveSetup {
    const setup = new LiveSetup();
    setup.github.returnsExisting = true;
    for (let number = 1; number <= taken; number++)
      setup.github.add(`https://github.com/monalisa/other/pull/${number}`);
    return setup;
  }

  public open(number: number, window: number = 1, others: readonly number[] = []): readonly number[] {
    return this.live.follow(1, window, new PullRequestFollow("card", [number, ...others].map(t => new HostReference("git-github", "octocat", "hello-world", t)), true))
      .references.map(t => t.number);
  }

  public follow(numbers: readonly number[], window: number = 1, follower: string = "panel", connection: number = 1): readonly number[] {
    return this.live.follow(connection, window, new PullRequestFollow(follower, numbers.map(t => new HostReference("git-github", "octocat", "hello-world", t))))
      .references.map(t => t.number);
  }

  public async steadyAsync(id: string): Promise<void> {
    await this.github.sendAsync(id, ": ping\n\n");
    await vi.advanceTimersByTimeAsync(40_000);
    await this.github.sendAsync(id, ": ping\n\n");
    await vi.advanceTimersByTimeAsync(10_000);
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

    await setup.steadyAsync("s1");
    await setup.github.endAsync("s1");
    await vi.advanceTimersByTimeAsync(12_000);
    const short = [setup.changed.splice(0), setup.lives.splice(0), setup.github.requests.splice(0)];
    await setup.steadyAsync("s1");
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
    vi.spyOn(Math, "random").mockReturnValue(0);
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(0);
    setup.clear();

    await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {\"data\":{\"outcome\":\"reconnect\"}}\n\n");
    await vi.advanceTimersByTimeAsync(2_000);
    setup.github.subscriptions.splice(0, 1, { ...setup.github.add("https://github.com/octocat/hello-world/pull/9"), id: "s9" });
    await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\",\"reason\":\"expired\"}\n\n");
    await vi.advanceTimersByTimeAsync(4_000);
    await setup.github.sendAsync("s3", "event: github.stream.end\ndata: ?\n\n");
    setup.github.refuse("open", 404);
    await vi.advanceTimersByTimeAsync(24_000);
    setup.live.dispose();

    assert.deepEqual(setup.github.requests, ["open s1", "create octocat/hello-world/pull/1", "open s3", "create octocat/hello-world/pull/1", "open s4",
      "create octocat/hello-world/pull/1", "open s5"]);
  });

  it.each([["after a comment", ": ping\n\n"], ["after its first event", headChanged], ["with reconnect", "event: github.stream.end\ndata: {\"outcome\":\"reconnect\"}\n\n"],
    ["with subscription_ended", "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\"}\n\n"], ["with nothing", ""]])(
    "waits longer each time GitHub ends the stream at once %s", async (_name, ending) => {
      const setup = new LiveSetup();
      setup.github.ending = ending;
      setup.follow([1]);
      await vi.advanceTimersByTimeAsync(3_600_000);
      setup.live.dispose();

      assert.equal(setup.github.count("open"), 18);
      assert.ok(setup.github.count("create") <= 18, String(setup.github.count("create")));
    });

  it("stays far below the account's requests an hour when GitHub ends 50 streams right after their first event, again and again", async () => {
    const setup = new LiveSetup();
    setup.github.ending = headChanged;
    setup.follow(Array.from({ length: 50 }, (_t, i) => i + 1));
    await vi.advanceTimersByTimeAsync(3_600_000);
    setup.live.dispose();

    assert.ok(setup.github.count("open") <= 50 * 18, String(setup.github.count("open")));
    assert.deepEqual([setup.github.count("list"), setup.github.count("create")], [1, 50]);
  });

  it("gives the places of an account GitHub refuses to another account's pull requests", async () => {
    const setup = new LiveSetup();
    setup.tokens.choose("github.com", "octocat/private", new SignedInAccount(2, "hubot", "gho_hubot"));
    setup.github.refusedTokens.set("Bearer gho_hubot", new RefusedRequest("list", 403, {}));
    const refused = Array.from({ length: 60 }, (_t, i) => new HostReference("git-github", "octocat", "private", i + 1));
    const others = [1, 2].map(t => new HostReference("git-github", "octocat", "hello-world", t));
    const follow = new PullRequestFollow("panel", [...refused, ...others]);
    setup.live.follow(1, 1, follow);
    await vi.advanceTimersByTimeAsync(5_000);
    const live = setup.live.follow(1, 1, follow);
    setup.live.dispose();

    assert.deepEqual([live.references, setup.github.count("list")], [others, 2]);
  });

  it("asks again after a refusal only with a place, and never takes one from a pull request that is followed", async () => {
    const setup = new LiveSetup();
    setup.tokens.choose("github.com", "octocat/private", new SignedInAccount(2, "hubot", "gho_hubot"));
    setup.github.refusedTokens.set("Bearer gho_hubot", new RefusedRequest("list", 429, { "Retry-After": "30" }));
    const [first, ...others] = Array.from({ length: 50 }, (_t, i) => new HostReference("git-github", "octocat", "hello-world", i + 1));
    assert.ok(!Object.isUndefined(first));
    const refused = new HostReference("git-github", "octocat", "private", 1);
    setup.live.follow(1, 1, new PullRequestFollow("panel", [first, refused, ...others]));
    await vi.advanceTimersByTimeAsync(52_000);
    const live = setup.live.follow(1, 1, new PullRequestFollow("panel", [first, refused, ...others]));
    const full: number = setup.github.count("list");
    setup.live.follow(1, 1, new PullRequestFollow("panel", [first, refused, ...others.slice(1)]));
    await vi.advanceTimersByTimeAsync(0);
    const free: number = setup.github.count("list");
    await vi.advanceTimersByTimeAsync(34_000);
    const again: number = setup.github.count("list");
    setup.live.dispose();

    assert.deepEqual([live.references.length, live.references.some(t => t.repository === "private")], [50, false]);
    assert.deepEqual([full, free, again], [2, 3, 4]);
  });

  it("keeps what is there at the limit after a restart and through a reconnection", async () => {
    const setup = new LiveSetup();
    for (let number = 1; number <= 74; number++)
      setup.github.add(`https://github.com/monalisa/other/pull/${number}`);
    setup.github.add("https://github.com/octocat/hello-world/pull/2");
    setup.follow([1, 2]);
    await vi.advanceTimersByTimeAsync(0);
    const started = setup.follow([1, 2]);
    await setup.github.sendAsync("s75", "event: github.stream.end\ndata: {\"outcome\":\"reconnect\"}\n\n");
    await vi.advanceTimersByTimeAsync(4_000);
    const again = setup.follow([1, 2]);
    setup.live.dispose();

    assert.deepEqual([started, again, setup.github.requests], [[2], [2], ["list", "open s75", "open s75"]]);
  });

  it("asks once for the account, not once for each of 50, while GitHub's list keeps failing", async () => {
    const setup = new LiveSetup();
    setup.github.failing.add("list");
    setup.follow(Array.from({ length: 50 }, (_t, i) => i + 1));
    await vi.advanceTimersByTimeAsync(3_600_000);
    setup.live.dispose();

    assert.ok(setup.github.requests.length <= 18, String(setup.github.requests.length));
    assert.equal(setup.github.count("list"), setup.github.requests.length);
  });

  it("starts anew with the account chosen for the repository, while it waits and while it is live, and leaves the others as they are", async () => {
    const setup = new LiveSetup();
    setup.github.refuse("list", 403);
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.live.accountsChosen();
    await vi.advanceTimersByTimeAsync(10_000);
    const waiting = [setup.follow([1]), setup.github.requests.splice(0)];
    setup.tokens.choose("github.com", "octocat/hello-world", new SignedInAccount(2, "hubot", "gho_hubot"));
    setup.live.accountsChosen();
    await vi.advanceTimersByTimeAsync(0);
    const chosen = [setup.follow([1]), setup.github.requests.splice(0), [...setup.github.tokens]];
    setup.github.tokens.clear();
    setup.tokens.choose("github.com", "octocat/hello-world", new SignedInAccount(3, "monalisa", "gho_monalisa"));
    setup.live.accountsChosen();
    await vi.advanceTimersByTimeAsync(0);
    const other = [setup.follow([1]), setup.github.requests.splice(0), [...setup.github.tokens]];
    setup.live.dispose();

    assert.deepEqual(waiting, [[], ["list"]]);
    assert.deepEqual(chosen, [[1], ["list", "create octocat/hello-world/pull/1", "open s1"], ["Bearer gho_token", "Bearer gho_hubot"]]);
    assert.deepEqual(other, [[1], ["list", "open s1"], ["Bearer gho_monalisa"]]);
  });

  it("leaves a pull request it stopped following alone, and logs a failure of its own while it asks for the account", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    const asking = vi.spyOn(setup.tokens, "tokenForAsync").mockRejectedValueOnce(new RangeError("broken"));
    setup.live.accountsChosen();
    await vi.advanceTimersByTimeAsync(0);
    const live = setup.follow([1]);
    setup.clear();
    asking.mockResolvedValueOnce("gho_hubot");
    setup.live.accountsChosen();
    setup.live.release(1, null);
    setup.live.dispose();
    await vi.advanceTimersByTimeAsync(0);
    const stopped = new LiveSetup();
    stopped.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    vi.spyOn(stopped.tokens, "tokenForAsync").mockRejectedValueOnce(new Error("stopped"));
    stopped.live.accountsChosen();
    stopped.live.dispose();
    await vi.advanceTimersByTimeAsync(0);

    assert.deepEqual([live, setup.github.requests, linesOf(stopped.log)], [[1], [], [on]]);
    assert.deepEqual(linesOf(setup.log), [on, "Following a pull request's events stopped on an unexpected failure: RangeError: broken"]);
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

  it("keeps a pull request nothing shows any more for two minutes, for one that comes back", async () => {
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

    assert.deepEqual([live, linesOf(setup.log)], [[], [on, "Following a pull request's events stopped on an unexpected failure: RangeError: broken"]]);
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
    assert.deepEqual(new Set(linesOf(setup.log)), new Set([on, "Following a pull request's events stopped on an unexpected failure: RangeError: broken"]));
  });

  it("follows the pull request being looked at above 75, gives its place back as soon as another one is, and leaves the rest to the timer", async () => {
    const setup = LiveSetup.full();
    setup.follow([1, 2, 3]);
    await vi.advanceTimersByTimeAsync(5_000);
    const none = setup.follow([1, 2, 3]);
    setup.open(2);
    await vi.advanceTimersByTimeAsync(1_000);
    const second = setup.follow([1, 2, 3]);
    setup.open(3);
    await vi.advanceTimersByTimeAsync(1_000);
    const third = setup.follow([1, 2, 3]);
    setup.live.dispose();

    assert.deepEqual([none, second, third], [[], [2], [3]]);
    assert.deepEqual(setup.github.requests, ["list", "create octocat/hello-world/pull/2", "open s76", "delete s76", "create octocat/hello-world/pull/3", "open s77", "delete s77"]);
    assert.deepEqual([setup.github.subscriptions.length, linesOf(setup.log)], [75, [full]]);
  });

  it("gives the place back at once when the window closes or the view hides, and not when another view's list changes", async () => {
    const setup = LiveSetup.full();
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.follow([1, 2]);
    const kept: number = setup.github.count("delete");
    setup.live.release(1, 1);
    await vi.advanceTimersByTimeAsync(0);
    const closed: number = setup.github.count("delete");
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.follow([], 1, "card");
    await vi.advanceTimersByTimeAsync(0);
    const hidden: number = setup.github.count("delete");
    setup.live.dispose();

    assert.deepEqual([kept, closed, hidden, setup.github.subscriptions.length], [0, 1, 2, 75]);
  });

  it("keeps the extra place for the pull request looked at last, also when an earlier view sends its own again, and goes back to that one", async () => {
    const setup = LiveSetup.full();
    setup.open(1, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.open(2, 2);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.open(1, 1, [5]);
    await vi.advanceTimersByTimeAsync(1_000);
    const last = [setup.open(1, 1), setup.open(2, 2)];
    setup.live.release(1, 2);
    await vi.advanceTimersByTimeAsync(1_000);
    const back = setup.open(1, 1);
    setup.live.dispose();

    assert.deepEqual([last, back], [[[], [2]], [1]]);
  });

  it("asks once and tells the window nothing when there is no place for the pull request being looked at, or GitHub refuses", async () => {
    const crowded = LiveSetup.full(95);
    crowded.open(1);
    await vi.advanceTimersByTimeAsync(60_000);
    const refused = LiveSetup.full(80);
    refused.github.refuse("create", 422);
    refused.open(1);
    await vi.advanceTimersByTimeAsync(60_000);
    const lives = [crowded.open(1), refused.open(1)];
    crowded.live.dispose();
    refused.live.dispose();

    assert.deepEqual([lives, crowded.changed, crowded.lives, refused.changed, refused.lives], [[[], []], [], [], [], []]);
    assert.deepEqual([crowded.github.requests, refused.github.requests], [["list"], ["list", "create octocat/hello-world/pull/1"]]);
    assert.deepEqual([linesOf(crowded.log), linesOf(refused.log)], [[full], [full]]);
  });

  it("follows the pull request being looked at even when 50 others are followed", async () => {
    const setup = new LiveSetup();
    const many: readonly number[] = Array.from({ length: 50 }, (_t, i) => i + 1);
    setup.follow(many);
    await vi.advanceTimersByTimeAsync(60_000);
    setup.open(60);
    await vi.advanceTimersByTimeAsync(1_000);
    const live = setup.open(60);
    const others = setup.follow(many);
    setup.live.dispose();

    assert.deepEqual([live, others.length], [[60], 49]);
  });

  it("gives the place back when it closes, and waits no longer than two seconds for GitHub", async () => {
    const setup = LiveSetup.full();
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await setup.live.closeAsync();
    const slow = LiveSetup.full();
    slow.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.spyOn(GitHubEvents.prototype, "deleteAsync").mockReturnValue(new Promise(() => undefined));
    let isClosed: boolean = false;
    const closing = slow.live.closeAsync().then(() => {
      isClosed = true;
    });
    await vi.advanceTimersByTimeAsync(1_999);
    const early: boolean = isClosed;
    await vi.advanceTimersByTimeAsync(1);
    await closing;

    assert.deepEqual([setup.github.requests.at(-1), early, isClosed], ["delete s76", false, true]);
  });

  it("gives back a place GitHub is still making when it closes, and waits no longer than two seconds for that either", async () => {
    const setup = LiveSetup.full();
    const answer = Promise.withResolvers<void>();
    const create = GitHubEvents.prototype.createAsync;
    const creating = vi.spyOn(GitHubEvents.prototype, "createAsync").mockImplementation(async function (this: GitHubEvents, ...values) {
      await answer.promise;
      return await create.apply(this, values);
    });
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    const closing = setup.live.closeAsync();
    await vi.advanceTimersByTimeAsync(1_000);
    answer.resolve();
    await closing;
    creating.mockReturnValue(new Promise(() => undefined));
    const slow = LiveSetup.full();
    slow.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    let isClosed: boolean = false;
    const closingSlow = slow.live.closeAsync().then(() => {
      isClosed = true;
    });
    await vi.advanceTimersByTimeAsync(1_999);
    const early: boolean = isClosed;
    await vi.advanceTimersByTimeAsync(1);
    await closingSlow;

    assert.deepEqual([creating.mock.calls.length, setup.github.requests, setup.github.subscriptions.length, early],
      [2, ["list", "create octocat/hello-world/pull/1", "delete s76"], 75, false]);
  });

  it("starts nothing any more once it is closing, whatever a view shows or signs in", async () => {
    const setup = LiveSetup.full();
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.spyOn(GitHubEvents.prototype, "deleteAsync").mockReturnValue(new Promise(() => undefined));
    const closing = setup.live.closeAsync();
    setup.clear();

    const answers = [setup.open(2), setup.follow([3])];
    setup.live.signInsChanged();
    setup.live.accountsChosen();
    setup.live.release(1, 1);
    await vi.advanceTimersByTimeAsync(2_000);
    await closing;
    await vi.advanceTimersByTimeAsync(600_000);

    assert.deepEqual([answers, setup.github.requests, setup.changed, setup.lives], [[[], []], [], [], []]);
  });

  it("asks GitHub nothing more for a signed-out account, and logs a failure of its own while it gives a place back", async () => {
    const setup = LiveSetup.full();
    setup.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.tokens.answer("token", null);
    setup.live.signInsChanged();
    await vi.advanceTimersByTimeAsync(1_000);
    const broken = LiveSetup.full();
    broken.open(1);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.spyOn(GitHubEvents.prototype, "deleteAsync").mockRejectedValue(new RangeError("broken"));
    broken.live.release(1, 1);
    await vi.advanceTimersByTimeAsync(0);
    setup.live.dispose();
    broken.live.dispose();

    assert.deepEqual([setup.github.count("delete"), linesOf(broken.log)], [0, [on, "Following a pull request's events stopped on an unexpected failure: RangeError: broken"]]);
  });

  it("gives back the place it made for a pull request once two checks in a row say it is merged or closed, and no other", async () => {
    const setup = new LiveSetup();
    setup.github.add("https://github.com/octocat/hello-world/pull/4");
    setup.follow([1, 2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(100_000);
    for (const number of [1, 4, 5])
      setup.github.states.set(number, number === 5 ? "CLOSED" : "MERGED");
    setup.follow([2]);
    await vi.advanceTimersByTimeAsync(499_999);
    const early: number = setup.github.count("delete");
    await vi.advanceTimersByTimeAsync(1);
    const given = setup.github.requests.filter(t => t.startsWith("delete"));
    await vi.advanceTimersByTimeAsync(600_000);
    const open: number = setup.github.streams.size;
    setup.live.dispose();

    assert.deepEqual([early, given.toSorted(), open], [0, ["delete s2", "delete s5"], 1]);
    assert.deepEqual([setup.github.reads, setup.github.count("delete")], [["1 3 5", "1 3 5", "3", "3"], 2]);
    assert.deepEqual(linesOf(setup.log), [on]);
  });

  it("keeps the place of one reopened before the second check or shown again meanwhile, and makes a new one for one reopened later", async () => {
    const setup = new LiveSetup();
    setup.follow([1, 2]);
    await vi.advanceTimersByTimeAsync(100_000);
    setup.github.states.set(1, "CLOSED").set(2, "CLOSED");
    setup.follow([]);
    await vi.advanceTimersByTimeAsync(300_000);
    setup.github.states.delete(1);
    const answer = Promise.withResolvers<void>();
    const { references } = setup;
    const readAsync = references.readAsync.bind(references);
    vi.spyOn(references, "readAsync").mockImplementationOnce(async (...values) => {
      await answer.promise;
      return await readAsync(...values);
    });
    await vi.advanceTimersByTimeAsync(200_000);
    setup.follow([2]);
    answer.resolve();
    await vi.advanceTimersByTimeAsync(0);
    const kept: number = setup.github.count("delete");
    setup.follow([]);
    await vi.advanceTimersByTimeAsync(900_000);
    const given = setup.github.requests.filter(t => t.startsWith("delete"));
    setup.github.states.clear();
    setup.follow([1, 2]);
    await vi.advanceTimersByTimeAsync(12_000);
    const live = setup.follow([1, 2]);
    setup.live.dispose();

    assert.deepEqual([kept, given, live, setup.github.count("create")], [0, ["delete s2"], [1, 2], 3]);
  });

  it("gives nothing back while the states can't be read, logs a failure of its own, checks again after both, and stops once nothing is left", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.github.states.set(1, "MERGED");
    setup.follow([]);
    setup.github.failing.add("read");
    await vi.advanceTimersByTimeAsync(600_000);
    setup.github.failing.clear();
    vi.spyOn(setup.references, "readAsync").mockRejectedValueOnce(new RangeError("broken"));
    await vi.advanceTimersByTimeAsync(300_000);
    await vi.advanceTimersByTimeAsync(300_000);
    const before: number = setup.github.count("delete");
    await vi.advanceTimersByTimeAsync(900_000);
    setup.live.dispose();

    assert.deepEqual([before, setup.github.count("delete"), setup.github.reads.length, linesOf(setup.log)],
      [0, 1, 4, [on, "Following a pull request's events stopped on an unexpected failure: RangeError: broken"]]);
  });

  it("logs a refused stream with GitHub's words, and that it is on again once the stream opens", async () => {
    const setup = new LiveSetup();
    setup.github.refuse("open", 403, {}, "Streams are paused.");
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    const refused: readonly string[] = [...linesOf(setup.log)];
    await vi.advanceTimersByTimeAsync(86_400_000);
    setup.live.dispose();

    assert.deepEqual([refused, linesOf(setup.log).slice(1)],
      [["Live updates from GitHub: refused, so pull requests are read on a timer. GitHub's answer: HTTP 403, Streams are paused."], [on]]);
  });

  it("makes no new subscription for a closed pull request while its state can't be read, neither at first nor later, but does for an open one", async () => {
    const setup = new LiveSetup();
    setup.follow([1, 2]);
    await vi.advanceTimersByTimeAsync(10_000);
    setup.clear();
    setup.github.states.set(1, "MERGED");
    setup.github.failing.add("read");
    setup.github.subscriptions.length = 0;
    for (const id of ["s1", "s2"])
      await setup.github.sendAsync(id, "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\",\"reason\":\"deleted\"}\n\n");
    await vi.advanceTimersByTimeAsync(5_000);
    const unread: number = setup.github.count("create");
    setup.github.failing.clear();
    await vi.advanceTimersByTimeAsync(60_000);
    const known: readonly string[] = setup.github.requests.filter(t => t.startsWith("create"));
    setup.github.failing.add("read");
    await vi.advanceTimersByTimeAsync(300_000);
    setup.github.failing.clear();
    await vi.advanceTimersByTimeAsync(300_000);
    setup.live.dispose();

    assert.deepEqual([unread, known, setup.github.count("create"), linesOf(setup.log)], [0, ["create octocat/hello-world/pull/2"], 1, [on]]);
  });

  it("checks nothing any more once it stopped, also while it reads", async () => {
    const setup = new LiveSetup();
    setup.follow([1]);
    await vi.advanceTimersByTimeAsync(1_000);
    setup.follow([]);
    const reading = vi.spyOn(setup.references, "readAsync").mockImplementationOnce((_list, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    }));
    await vi.advanceTimersByTimeAsync(300_000);
    setup.live.dispose();
    await vi.advanceTimersByTimeAsync(900_000);

    assert.deepEqual([reading.mock.calls.length, linesOf(setup.log)], [1, [on]]);
  });

  it.each([["ends", false], ["is gone", true]])("makes no new subscription when the one of a closed pull request %s, has its views read it, and follows it again once it is reopened while they show it",
    async (_name, isGone) => {
      const setup = new LiveSetup();
      setup.follow([1]);
      await vi.advanceTimersByTimeAsync(10_000);
      setup.clear();
      setup.github.states.set(1, "MERGED");
      setup.github.subscriptions.length = 0;

      if (isGone) {
        setup.github.refuse("open", 404);
        await setup.github.endAsync("s1");
      } else
        await setup.github.sendAsync("s1", "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\",\"reason\":\"deleted\"}\n\n");
      await vi.advanceTimersByTimeAsync(400_000);
      const closed = [setup.github.count("create"), setup.changed.splice(0), setup.lives.splice(0)];
      setup.github.states.clear();
      await vi.advanceTimersByTimeAsync(300_000);
      const live = setup.follow([1]);
      setup.live.dispose();

      assert.deepEqual([closed, live, setup.github.count("create"), linesOf(setup.log)], [[0, ["1/1: 1"], ["1/1: "]], [1], 1, [on]]);
    });
});
