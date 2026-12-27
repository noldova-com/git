/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { EventsRefusal } from "../../src/enums/events-refusal.ts";
import { EventsRefusedException } from "../../src/exceptions/events-refused.exception.ts";
import { AccountSubscriptions } from "../../src/services/account-subscriptions.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { LiveState } from "../../src/services/live-state.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";
import { SubscriptionTaking } from "../fixtures/subscription-taking.fixture.ts";

const { signal } = SubscriptionTaking;
const fail = (error: unknown): void => assert.fail(String(error));

class FullAccount {
  public readonly github: FakeEvents = new FakeEvents();
  public readonly events: GitHubEvents = new GitHubEvents(this.github.fetch);
  public readonly failures: unknown[] = [];
  public readonly lines: string[] = [];
  public readonly subscriptions: AccountSubscriptions = new AccountSubscriptions(this.events, "gho_token", t => void this.failures.push(t),
    new LiveState(t => void this.lines.push(t)));

  public constructor(taken: number) {
    this.github.returnsExisting = true;
    for (let number = 1; number <= taken; number++)
      this.github.add(`https://github.com/monalisa/other/pull/${number}`);
  }

  public get deletions(): readonly string[] {
    return this.github.requests.filter(t => t.startsWith("delete"));
  }

  public giveBack(number: number): void {
    this.subscriptions.giveBack(SubscriptionTaking.addressOf(number));
  }
}

describe("AccountSubscriptions", () => {
  beforeEach(() => {
    MockClock.use(1_800_000_000_000);
    vi.spyOn(Math, "random").mockReturnValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("uses a subscription that is already there, and makes one a second for the others, listing once a minute", async () => {
    const github = new FakeEvents();
    github.add(SubscriptionTaking.addressOf(1));
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));

    const taking = [1, 2, 3].map(t => subscriptions.takeAsync(SubscriptionTaking.addressOf(t), signal, () => false));
    await vi.advanceTimersByTimeAsync(999);
    const before: number = github.count("create");
    await vi.advanceTimersByTimeAsync(1);
    const ids = (await Promise.all(taking)).map(t => t.id);
    await vi.advanceTimersByTimeAsync(60_000);
    const again = await SubscriptionTaking.outcomeAsync(subscriptions, 2);
    const fourth = await SubscriptionTaking.outcomeAsync(subscriptions, 4);

    assert.deepEqual([before, ids, again, fourth], [1, ["s1", "s2", "s3"], "s2", "s4"]);
    assert.deepEqual(github.requests, ["list", "create octocat/hello-world/pull/2", "create octocat/hello-world/pull/3", "list", "create octocat/hello-world/pull/4"]);
  });

  it("leaves 25 of the 100 free, counting every active subscription, and tries again after ten minutes", async () => {
    const github = new FakeEvents();
    for (let number = 1; number <= 75; number++)
      github.add(`https://github.com/monalisa/other/pull/${number}`, ["other"], number === 1 ? 300_000 : undefined);
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));

    const full = await SubscriptionTaking.outcomeAsync(subscriptions, 1);
    await vi.advanceTimersByTimeAsync(400_000);
    const still = await SubscriptionTaking.outcomeAsync(subscriptions, 1);
    await vi.advanceTimersByTimeAsync(200_000);
    const free = await SubscriptionTaking.outcomeAsync(subscriptions, 1);

    assert.deepEqual([full, still, free, github.count("create")], [["Full", 600_000], ["Full", 200_000], "s76", 1]);
  });

  it("asks GitHub nothing more for any pull request while the account waits, but goes on after one that is missing", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));
    github.refuse("create", 404);
    github.refuse("list", 403);

    const refused = [await SubscriptionTaking.outcomeAsync(subscriptions, 1), await SubscriptionTaking.outcomeAsync(subscriptions, 2)];
    await vi.advanceTimersByTimeAsync(86_400_000);
    const missing = await SubscriptionTaking.outcomeAsync(subscriptions, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    const next = await SubscriptionTaking.outcomeAsync(subscriptions, 2);

    assert.deepEqual([refused, missing, next], [[["NotEnabled", 86_400_000], ["NotEnabled", 86_400_000]], ["Missing", 3_600_000], "s1"]);
    assert.equal(github.requests.length, 4);
  });

  it("asks for nothing once its caller has stopped, and makes a new subscription after the old one ended or was forgotten", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));
    const stopped: Error = new Error("stopped");

    const none = await SubscriptionTaking.outcomeAsync(subscriptions, 1, AbortSignal.abort(stopped));
    const asked: number = github.requests.length;
    const first = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal, () => false);
    await vi.advanceTimersByTimeAsync(86_400_000);
    const second = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal, () => false);
    subscriptions.forget(second);
    await vi.advanceTimersByTimeAsync(1_000);
    const third = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal, () => false);

    assert.deepEqual([none, asked, first.id, second.id, third.id], [stopped, 0, "s1", "s2", "s3"]);
  });

  it("gives a subscription that is already there at the limit, while the account waits and while others are being made", async () => {
    const github = new FakeEvents();
    for (let number = 1; number <= 75; number++)
      github.add(number <= 2 ? SubscriptionTaking.addressOf(number) : `https://github.com/monalisa/other/pull/${number}`);
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));
    const roomy = new FakeEvents();
    roomy.add(SubscriptionTaking.addressOf(1));
    const making = new AccountSubscriptions(new GitHubEvents(roomy.fetch), "gho_token", fail, new LiveState(() => undefined));

    const full = await SubscriptionTaking.outcomeAsync(subscriptions, 3);
    const known = [await SubscriptionTaking.outcomeAsync(subscriptions, 1), await SubscriptionTaking.outcomeAsync(subscriptions, 2)];
    const made = [await SubscriptionTaking.outcomeAsync(making, 2), await SubscriptionTaking.outcomeAsync(making, 3), await SubscriptionTaking.outcomeAsync(making, 1)];

    assert.deepEqual([full, known, github.requests], [["Full", 600_000], ["s1", "s2"], ["list"]]);
    assert.deepEqual(made, ["s2", "waiting", "s1"]);
  });

  it("keeps one growing wait for the account after a failure that names none, from the list or the creation, until one is made", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));
    github.failing.add("list");

    const first = [await SubscriptionTaking.outcomeAsync(subscriptions, 1), await SubscriptionTaking.outcomeAsync(subscriptions, 2)];
    await vi.advanceTimersByTimeAsync(4_000);
    github.failing.clear();
    github.refuse("create", 429, { "Retry-After": "0" });
    const second = await SubscriptionTaking.outcomeAsync(subscriptions, 2);
    await vi.advanceTimersByTimeAsync(8_000);
    const made = await SubscriptionTaking.outcomeAsync(subscriptions, 2);
    await vi.advanceTimersByTimeAsync(1_000);
    github.refuse("create", 500);
    const third = await SubscriptionTaking.outcomeAsync(subscriptions, 1);

    assert.deepEqual([first, second, made, third], [[["Unavailable", 4_000], ["Unavailable", 4_000]], ["Unavailable", 8_000], "s1", ["Unavailable", 4_000]]);
    assert.deepEqual(github.requests, ["list", "list", "create octocat/hello-world/pull/2", "create octocat/hello-world/pull/2", "create octocat/hello-world/pull/1"]);
  });

  it("waits for the whole account when the list itself is gone, and passes on any other failure", async () => {
    const github = new FakeEvents();
    const events = new GitHubEvents(github.fetch);
    const subscriptions = new AccountSubscriptions(events, "gho_token", fail, new LiveState(() => undefined));
    const defect: RangeError = new RangeError("broken");
    github.refuse("list", 404);

    const gone = [await SubscriptionTaking.outcomeAsync(subscriptions, 1), await SubscriptionTaking.outcomeAsync(subscriptions, 2)];
    vi.spyOn(events, "listAsync").mockRejectedValue(defect);
    await vi.advanceTimersByTimeAsync(3_600_000);
    const broken = await SubscriptionTaking.outcomeAsync(subscriptions, 1);

    assert.deepEqual([gone, broken, github.requests], [[["NotEnabled", 3_600_000], ["NotEnabled", 3_600_000]], defect, ["list"]]);
  });

  it("counts a listed subscription it can't read as active", async () => {
    const github = new FakeEvents();
    github.add(SubscriptionTaking.addressOf(1));
    for (let number = 2; number <= 75; number++)
      github.subscriptions.push({ ...github.add("https://github.com/monalisa/other/pull/1"), expires_at: "soon" });
    github.subscriptions.splice(0, github.subscriptions.length, ...github.subscriptions.filter((t, i) => i === 0 || t.expires_at === "soon"));
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));

    assert.deepEqual([await SubscriptionTaking.outcomeAsync(subscriptions, 2), await SubscriptionTaking.outcomeAsync(subscriptions, 1)], [["Full", 600_000], "s1"]);
  });

  it("gives the pull request being looked at a place from 75 up to 95, at once while the others wait, and none at 95", async () => {
    const account = new FullAccount(75);
    const other = await SubscriptionTaking.outcomeAsync(account.subscriptions, 1);
    const opened = await SubscriptionTaking.openedAsync(account.subscriptions, 2);
    const still = await SubscriptionTaking.outcomeAsync(account.subscriptions, 3);
    const almost = new FullAccount(94);
    const last = await SubscriptionTaking.openedAsync(almost.subscriptions, 1);
    const full = new FullAccount(95);
    const none = await SubscriptionTaking.openedAsync(full.subscriptions, 1);
    const again = await SubscriptionTaking.openedAsync(full.subscriptions, 1);

    assert.deepEqual([other, opened, still], [["Full", 600_000], "s76", ["Full", 600_000]]);
    assert.deepEqual([last, none, again, full.github.requests], ["s95", ["Full", 600_000], ["Full", 600_000], ["list"]]);
  });

  it("lets the pull request being looked at wait as the others do once GitHub itself refuses", async () => {
    const account = new FullAccount(80);
    account.github.refuse("create", 422);

    const refused = await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    const again = await SubscriptionTaking.openedAsync(account.subscriptions, 2);

    assert.deepEqual([refused, again, account.github.requests], [["Full", 600_000], ["Full", 600_000], ["list", "create octocat/hello-world/pull/1"]]);
  });

  it("deletes a subscription made above 75 when its place is given back, once, and never one made below, listed or handed out by GitHub", async () => {
    const account = new FullAccount(74);
    await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    await SubscriptionTaking.openedAsync(account.subscriptions, 2);
    account.github.add(SubscriptionTaking.addressOf(3));
    await vi.advanceTimersByTimeAsync(1_000);
    const handed = await SubscriptionTaking.openedAsync(account.subscriptions, 3);
    const extras: readonly boolean[] = [1, 2, 3].map(t => account.subscriptions.holdsExtra(SubscriptionTaking.addressOf(t)));

    for (const number of [1, 2, 3, 2, 4])
      account.giveBack(number);
    await vi.advanceTimersByTimeAsync(0);

    assert.deepEqual([handed, extras, account.deletions, account.failures], ["s77", [false, true, false], ["delete s76"], []]);
  });

  it("deletes one whose caller stopped, or whose pull request isn't looked at any more, while GitHub was making it", async () => {
    const account = new FullAccount(75);
    const stop = new AbortController();
    let isOpened: boolean = true;
    const createAsync = account.events.createAsync.bind(account.events);
    const creating = vi.spyOn(account.events, "createAsync").mockImplementationOnce(async (...made) => {
      stop.abort(new Error("stopped"));
      return createAsync(...made);
    });
    const stopped = await SubscriptionTaking.outcomeAsync(account.subscriptions, 1, stop.signal, true);
    creating.mockImplementationOnce(async (...made) => {
      isOpened = false;
      return createAsync(...made);
    });
    const taking = account.subscriptions.takeAsync(SubscriptionTaking.addressOf(2), signal, () => isOpened);
    const refused = assert.rejects(taking, { refusal: "Full" });
    await vi.advanceTimersByTimeAsync(1_000);
    await refused;

    assert.deepEqual([stopped, account.deletions, account.github.subscriptions.length], [stop.signal.reason, ["delete s76", "delete s77"], 75]);
  });

  it("makes none when the pull request stops being looked at during the wait of a second", async () => {
    const account = new FullAccount(75);
    let isOpened: boolean = true;
    await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    const refused = assert.rejects(account.subscriptions.takeAsync(SubscriptionTaking.addressOf(2), signal, () => isOpened), { refusal: "Full" });
    await vi.advanceTimersByTimeAsync(500);

    isOpened = false;
    await vi.advanceTimersByTimeAsync(500);
    await refused;

    assert.equal(account.github.count("create"), 1);
  });

  it("asks for the pull request being looked at before those that waited longer", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token", fail, new LiveState(() => undefined));

    const taking = [1, 2, 3].map(t => subscriptions.takeAsync(SubscriptionTaking.addressOf(t), signal, () => t === 3));
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all(taking);

    assert.deepEqual(github.requests, ["list", "create octocat/hello-world/pull/1", "create octocat/hello-world/pull/3", "create octocat/hello-world/pull/2"]);
  });

  it("tries a failed deletion again after a growing wait or as long as GitHub asks, counts its place until then, and is done once it is gone", async () => {
    const account = new FullAccount(94);
    await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    account.github.refuse("delete", 500);
    account.github.refuse("delete", 503, { "Retry-After": "30" });
    account.github.refuse("delete", 404);
    account.giveBack(1);
    await vi.advanceTimersByTimeAsync(1_000);
    const full = await SubscriptionTaking.openedAsync(account.subscriptions, 2);
    await vi.advanceTimersByTimeAsync(2_999);
    const early: number = account.deletions.length;
    await vi.advanceTimersByTimeAsync(1);
    const second: number = account.deletions.length;
    await vi.advanceTimersByTimeAsync(29_999);
    const waited: number = account.deletions.length;
    account.github.subscriptions.pop();
    await vi.advanceTimersByTimeAsync(600_000);

    assert.deepEqual([full, early, second, waited, account.deletions.length], [["Full", 600_000], 1, 2, 2, 3]);
    assert.equal(await SubscriptionTaking.openedAsync(account.subscriptions, 2), "s96");
  });

  it("keeps a subscription GitHub hands out again while its deletion waits, and gives it back later", async () => {
    const account = new FullAccount(75);
    await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    account.github.failing.add("delete");
    account.giveBack(1);
    await vi.advanceTimersByTimeAsync(1_000);
    const again = await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    account.github.failing.clear();
    await vi.advanceTimersByTimeAsync(600_000);
    const kept: number = account.deletions.length;
    account.giveBack(1);
    await vi.advanceTimersByTimeAsync(0);

    assert.deepEqual([again, kept, account.deletions.length, account.github.subscriptions.length], ["s76", 1, 2, 75]);
  });

  it("leaves one it is giving back out of the next list it reads", async () => {
    const account = new FullAccount(75);
    await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    account.github.failing.add("delete");
    account.giveBack(1);
    await vi.advanceTimersByTimeAsync(60_000);
    await SubscriptionTaking.openedAsync(account.subscriptions, 2);

    const asked = await SubscriptionTaking.openedAsync(account.subscriptions, 1);
    await vi.advanceTimersByTimeAsync(1_000);

    assert.deepEqual([asked, await SubscriptionTaking.openedAsync(account.subscriptions, 1)], ["waiting", "s76"]);
    assert.equal(account.github.count("create octocat/hello-world/pull/1"), 2);
  });

  it("stops deleting when the token is refused, the account is closed or the subscription has ended, and passes on any other failure", async () => {
    const refused = new FullAccount(75);
    await SubscriptionTaking.openedAsync(refused.subscriptions, 1);
    refused.github.refuse("delete", 401);
    refused.giveBack(1);
    await vi.advanceTimersByTimeAsync(600_000);
    const closed = new FullAccount(75);
    await SubscriptionTaking.openedAsync(closed.subscriptions, 1);
    closed.subscriptions.close();
    closed.giveBack(1);
    await closed.subscriptions.settledAsync();
    const ended = new FullAccount(75);
    await SubscriptionTaking.openedAsync(ended.subscriptions, 1);
    await vi.advanceTimersByTimeAsync(86_400_000);
    ended.giveBack(1);
    await vi.advanceTimersByTimeAsync(0);
    const broken = new FullAccount(75);
    const defect: RangeError = new RangeError("broken");
    await SubscriptionTaking.openedAsync(broken.subscriptions, 1);
    vi.spyOn(broken.events, "deleteAsync").mockRejectedValue(defect);
    broken.giveBack(1);
    await vi.advanceTimersByTimeAsync(0);

    assert.deepEqual([refused, closed, ended].map(t => t.deletions.length), [1, 0, 0]);
    assert.deepEqual(broken.failures, [defect]);
  });

  it("holds no extra place for a subscription GitHub ended", async () => {
    const account = new FullAccount(75);
    const made = await account.subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal, () => true);

    account.subscriptions.forget(made);
    account.giveBack(1);
    await vi.advanceTimersByTimeAsync(0);

    assert.deepEqual([account.subscriptions.holdsExtra(SubscriptionTaking.addressOf(1)), account.deletions], [false, []]);
  });

  it("knows the subscriptions GitHub made for it, below 75 too, and deletes one only when it is told to", async () => {
    const account = new FullAccount(10);
    account.github.add(SubscriptionTaking.addressOf(1));
    for (const number of [1, 2, 3])
      await SubscriptionTaking.outcomeAsync(account.subscriptions, number);
    await vi.advanceTimersByTimeAsync(1_000);
    const made: readonly boolean[] = [1, 2, 3, 4].map(t => account.subscriptions.holdsMade(SubscriptionTaking.addressOf(t)));

    for (const number of [1, 2, 2, 4])
      account.subscriptions.giveBackMade(SubscriptionTaking.addressOf(number));
    await vi.advanceTimersByTimeAsync(0);
    const left: readonly boolean[] = [2, 3].map(t => account.subscriptions.holdsMade(SubscriptionTaking.addressOf(t)));

    assert.deepEqual([made, account.deletions, left, account.failures], [[false, true, true, false], ["delete s12"], [false, true], []]);
  });

  it("keeps one below 75 that is asked for again while its deletion waits, and doesn't take it for one above", async () => {
    const account = new FullAccount(0);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 1);
    account.github.failing.add("delete");
    account.subscriptions.giveBackMade(SubscriptionTaking.addressOf(1));
    await vi.advanceTimersByTimeAsync(1_000);
    const again = await SubscriptionTaking.outcomeAsync(account.subscriptions, 1);
    account.github.failing.clear();
    await vi.advanceTimersByTimeAsync(600_000);
    const holds: readonly boolean[] = [account.subscriptions.holdsMade(SubscriptionTaking.addressOf(1)), account.subscriptions.holdsExtra(SubscriptionTaking.addressOf(1))];

    assert.deepEqual([again, holds, account.deletions, account.github.subscriptions.length], ["s1", [true, false], ["delete s1"], 1]);
  });

  it("says once that it follows, that the places are used up, that GitHub refuses and why, and that GitHub doesn't answer", async () => {
    const account = new FullAccount(74);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 1);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 2);
    await SubscriptionTaking.openedAsync(account.subscriptions, 3);
    await vi.advanceTimersByTimeAsync(600_000);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 2);
    account.github.subscriptions.splice(0, 10);
    await vi.advanceTimersByTimeAsync(600_000);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 2);
    await vi.advanceTimersByTimeAsync(1_000);
    account.github.refuse("create", 403, {}, "Event subscriptions are not enabled for this account.");
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 4);
    await vi.advanceTimersByTimeAsync(86_400_000);
    vi.spyOn(account.events, "listAsync").mockRejectedValueOnce(new EventsRefusedException(EventsRefusal.Unavailable));
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 4);
    await vi.advanceTimersByTimeAsync(86_400_000);
    account.github.refuse("list", 401);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 4);
    await vi.advanceTimersByTimeAsync(86_400_000);
    await SubscriptionTaking.outcomeAsync(account.subscriptions, 4);

    assert.deepEqual(account.lines, ["Live updates from GitHub: on.",
      "Live updates from GitHub: no free place for more pull requests, so the others are read on a timer.",
      "Live updates from GitHub: on.",
      "Live updates from GitHub: refused, so pull requests are read on a timer. GitHub's answer: HTTP 403, Event subscriptions are not enabled for this account.",
      "Live updates from GitHub: GitHub didn't answer, so pull requests are read on a timer.",
      "Live updates from GitHub: on."]);
  });
});
