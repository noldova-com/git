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

import { AccountSubscriptions } from "../../src/services/account-subscriptions.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";
import { SubscriptionTaking } from "../fixtures/subscription-taking.fixture.ts";

const { signal } = SubscriptionTaking;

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
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");

    const taking = [1, 2, 3].map(t => subscriptions.takeAsync(SubscriptionTaking.addressOf(t), signal));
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
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");

    const full = await SubscriptionTaking.outcomeAsync(subscriptions, 1);
    await vi.advanceTimersByTimeAsync(400_000);
    const still = await SubscriptionTaking.outcomeAsync(subscriptions, 1);
    await vi.advanceTimersByTimeAsync(200_000);
    const free = await SubscriptionTaking.outcomeAsync(subscriptions, 1);

    assert.deepEqual([full, still, free, github.count("create")], [["Full", 600_000], ["Full", 200_000], "s76", 1]);
  });

  it("asks GitHub nothing more for any pull request while the account waits, but goes on after one that is missing", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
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
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
    const stopped: Error = new Error("stopped");

    const none = await SubscriptionTaking.outcomeAsync(subscriptions, 1, AbortSignal.abort(stopped));
    const asked: number = github.requests.length;
    const first = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal);
    await vi.advanceTimersByTimeAsync(86_400_000);
    const second = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal);
    subscriptions.forget(second);
    await vi.advanceTimersByTimeAsync(1_000);
    const third = await subscriptions.takeAsync(SubscriptionTaking.addressOf(1), signal);

    assert.deepEqual([none, asked, first.id, second.id, third.id], [stopped, 0, "s1", "s2", "s3"]);
  });

  it("gives a subscription that is already there at the limit, while the account waits and while others are being made", async () => {
    const github = new FakeEvents();
    for (let number = 1; number <= 75; number++)
      github.add(number <= 2 ? SubscriptionTaking.addressOf(number) : `https://github.com/monalisa/other/pull/${number}`);
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
    const roomy = new FakeEvents();
    roomy.add(SubscriptionTaking.addressOf(1));
    const making = new AccountSubscriptions(new GitHubEvents(roomy.fetch), "gho_token");

    const full = await SubscriptionTaking.outcomeAsync(subscriptions, 3);
    const known = [await SubscriptionTaking.outcomeAsync(subscriptions, 1), await SubscriptionTaking.outcomeAsync(subscriptions, 2)];
    const made = [await SubscriptionTaking.outcomeAsync(making, 2), await SubscriptionTaking.outcomeAsync(making, 3), await SubscriptionTaking.outcomeAsync(making, 1)];

    assert.deepEqual([full, known, github.requests], [["Full", 600_000], ["s1", "s2"], ["list"]]);
    assert.deepEqual(made, ["s2", "waiting", "s1"]);
  });

  it("keeps one growing wait for the account after a failure that names none, from the list or the creation, until one is made", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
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
    const subscriptions = new AccountSubscriptions(events, "gho_token");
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
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");

    assert.deepEqual([await SubscriptionTaking.outcomeAsync(subscriptions, 2), await SubscriptionTaking.outcomeAsync(subscriptions, 1)], [["Full", 600_000], "s1"]);
  });
});
