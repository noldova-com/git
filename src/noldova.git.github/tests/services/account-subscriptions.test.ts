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

import { EventsRefusedException } from "../../src/exceptions/events-refused.exception.ts";
import type { EventSubscription } from "../../src/models/event-subscription.ts";
import { AccountSubscriptions } from "../../src/services/account-subscriptions.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { FakeEvents } from "../fixtures/fake-events.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";

const signal: AbortSignal = new AbortController().signal;

function addressOf(number: number): string {
  return `https://github.com/octocat/hello-world/pull/${number}`;
}

async function outcomeAsync(taking: Promise<EventSubscription>): Promise<unknown> {
  let outcome: unknown = "waiting";
  void taking.then(t => {
    outcome = t.id;
  }, (error: unknown) => {
    outcome = error instanceof EventsRefusedException ? [error.refusal, error.retryAfter] : error;
  });
  await vi.advanceTimersByTimeAsync(0);
  return outcome;
}

describe("AccountSubscriptions", () => {
  beforeEach(() => {
    MockClock.use(1_800_000_000_000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("uses a subscription that is already there, and makes one a second for the others, listing once a minute", async () => {
    const github = new FakeEvents();
    github.add(addressOf(1));
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");

    const taking = [1, 2, 3].map(t => subscriptions.takeAsync(addressOf(t), signal));
    await vi.advanceTimersByTimeAsync(999);
    const before: number = github.count("create");
    await vi.advanceTimersByTimeAsync(1);
    const ids = (await Promise.all(taking)).map(t => t.id);
    await vi.advanceTimersByTimeAsync(60_000);
    const again = await outcomeAsync(subscriptions.takeAsync(addressOf(2), signal));
    const fourth = await outcomeAsync(subscriptions.takeAsync(addressOf(4), signal));

    assert.deepEqual([before, ids, again, fourth], [1, ["s1", "s2", "s3"], "s2", "s4"]);
    assert.deepEqual(github.requests, ["list", "create octocat/hello-world/pull/2", "create octocat/hello-world/pull/3", "list", "create octocat/hello-world/pull/4"]);
  });

  it("leaves 25 of the 100 free, counting every active subscription, and tries again after ten minutes", async () => {
    const github = new FakeEvents();
    for (let number = 1; number <= 75; number++)
      github.add(`https://github.com/monalisa/other/pull/${number}`, ["other"], number === 1 ? 300_000 : undefined);
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");

    const full = await outcomeAsync(subscriptions.takeAsync(addressOf(1), signal));
    await vi.advanceTimersByTimeAsync(400_000);
    const still = await outcomeAsync(subscriptions.takeAsync(addressOf(1), signal));
    await vi.advanceTimersByTimeAsync(200_000);
    const free = await outcomeAsync(subscriptions.takeAsync(addressOf(1), signal));

    assert.deepEqual([full, still, free, github.count("create")], [["Full", 600_000], ["Full", 200_000], "s76", 1]);
  });

  it("asks GitHub nothing more for any pull request while the account waits, but goes on after one that is missing", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
    github.refuse("create", 404);
    github.refuse("list", 403);

    const refused = [await outcomeAsync(subscriptions.takeAsync(addressOf(1), signal)), await outcomeAsync(subscriptions.takeAsync(addressOf(2), signal))];
    await vi.advanceTimersByTimeAsync(86_400_000);
    const missing = await outcomeAsync(subscriptions.takeAsync(addressOf(1), signal));
    await vi.advanceTimersByTimeAsync(1_000);
    const next = await outcomeAsync(subscriptions.takeAsync(addressOf(2), signal));

    assert.deepEqual([refused, missing, next], [[["NotEnabled", 86_400_000], ["NotEnabled", 86_400_000]], ["Missing", 3_600_000], "s1"]);
    assert.equal(github.requests.length, 4);
  });

  it("asks for nothing once its caller has stopped, and makes a new subscription after the old one ended or was forgotten", async () => {
    const github = new FakeEvents();
    const subscriptions = new AccountSubscriptions(new GitHubEvents(github.fetch), "gho_token");
    const stopped: Error = new Error("stopped");

    const none = await outcomeAsync(subscriptions.takeAsync(addressOf(1), AbortSignal.abort(stopped)));
    const asked: number = github.requests.length;
    const first = await subscriptions.takeAsync(addressOf(1), signal);
    await vi.advanceTimersByTimeAsync(86_400_000);
    const second = await subscriptions.takeAsync(addressOf(1), signal);
    subscriptions.forget(second);
    await vi.advanceTimersByTimeAsync(1_000);
    const third = await subscriptions.takeAsync(addressOf(1), signal);

    assert.deepEqual([none, asked, first.id, second.id, third.id], [stopped, 0, "s1", "s2", "s3"]);
  });
});
