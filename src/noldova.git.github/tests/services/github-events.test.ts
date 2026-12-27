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
import { GitHubEvents } from "../../src/services/github-events.ts";
import { EventsOutcome } from "../fixtures/events-outcome.fixture.ts";
import { FakeGitHub } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const address: string = "https://github.com/octocat/hello-world/pull/1";
const types: readonly string[] = ["com.github.pull_request.check_suite.status.changed.v1", "com.github.pull_request.head.changed.v1",
  "com.github.pull_request.merge_conflict.v1", "com.github.pull_request.review.submitted.v1", "com.github.pull_request.state.changed.v1"];
const json = { id: "s1", resource_url: address, event_types: types, expires_at: "2027-01-16T08:00:00Z" };

describe("GitHubEvents", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists the account's subscriptions, makes one for a pull request's five event types and opens its stream, each with the token", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ subscriptions: [json] }), FakeGitHub.json(json, 201), FakeGitHub.json(json), new Response("", { headers: { "Content-Type": "text/event-stream" } }));
    const events = new GitHubEvents(github.fetch);

    const { subscriptions: [listed] } = await events.listAsync("gho_token", signal);
    const created = await events.createAsync("gho_token", address, signal);
    const existing = await events.createAsync("gho_token", address, signal);
    const stream = await events.openAsync("gho_token", "s/1", signal);

    assert.deepEqual([listed, listed?.id, listed?.expiresAt], [created.subscription, "s1", Date.parse("2027-01-16T08:00:00Z")]);
    assert.deepEqual([created.isNew, existing.isNew, existing.subscription], [true, false, listed]);
    assert.ok(stream instanceof ReadableStream);
    assert.deepEqual(github.requests.map(t => [t.init.method ?? "GET", t.url, t.header("Authorization"), t.header("Accept"), t.init.redirect]), [
      ["GET", "https://api.github.com/event-subscriptions?per_page=100", "Bearer gho_token", "application/vnd.github+json", "manual"],
      ["POST", "https://api.github.com/event-subscriptions", "Bearer gho_token", "application/vnd.github+json", "manual"],
      ["POST", "https://api.github.com/event-subscriptions", "Bearer gho_token", "application/vnd.github+json", "manual"],
      ["GET", "https://api.github.com/event-subscriptions/s%2F1/events", "Bearer gho_token", "text/event-stream", "manual"]
    ]);
    assert.deepEqual(github.requests[1]?.body, { resource_url: address, event_types: types });
  });

  it("deletes a subscription with the token, and says why GitHub refused to", async () => {
    const github = new FakeGitHub();
    github.answer(new Response(null, { status: 204 }), new Response("{}", { status: 404 }));
    const events = new GitHubEvents(github.fetch);

    await events.deleteAsync("gho_token", "s/1");
    await assert.rejects(events.deleteAsync("gho_token", "s2"), { name: "EventsRefusedException", refusal: "Missing" });

    assert.deepEqual(github.requests.map(t => [t.init.method, t.url, t.header("Authorization"), t.init.redirect]), [
      ["DELETE", "https://api.github.com/event-subscriptions/s%2F1", "Bearer gho_token", "manual"],
      ["DELETE", "https://api.github.com/event-subscriptions/s2", "Bearer gho_token", "manual"]
    ]);
  });

  it("says why GitHub refused, and how long to wait", async () => {
    const reset: string = String(1_800_000_000 + 90);

    assert.deepEqual(await Promise.all([
      EventsOutcome.refusalOf(new Response(null, { status: 401 })),
      EventsOutcome.refusalOf(new Response("{}", { status: 403 })),
      EventsOutcome.refusalOf(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } })),
      EventsOutcome.refusalOf(new Response(null, { status: 404 })),
      EventsOutcome.refusalOf(new Response(null, { status: 422 })),
      EventsOutcome.refusalOf(new Response(null, { status: 429, headers: { "Retry-After": "7" } })),
      EventsOutcome.refusalOf(new Response(null, { status: 503, headers: { "Retry-After": "5", "x-ratelimit-reset": reset } })),
      EventsOutcome.refusalOf(new Response(null, { status: 500, headers: { "x-ratelimit-reset": reset } })),
      EventsOutcome.refusalOf(new Response(null, { status: 302 })),
      EventsOutcome.refusalOf(new Response(null, { status: 429, headers: { "x-ratelimit-reset": "1" } })),
      EventsOutcome.refusalOf(new Response(null, { status: 429, headers: { "x-ratelimit-remaining": "4000", "x-ratelimit-reset": reset } })),
      EventsOutcome.refusalOf(FakeGitHub.json({ message: "You have exceeded a secondary rate limit" }, 403, { "x-ratelimit-remaining": "4000", "x-ratelimit-reset": reset }))
    ]), [["SignedOut", null], ["NotEnabled", 86_400_000], ["Unavailable", 90_000], ["Missing", 3_600_000], ["Full", 600_000], ["Unavailable", 7_000],
      ["Unavailable", 5_000], ["Unavailable", null], ["Unavailable", null], ["Unavailable", 0], ["Unavailable", 60_000],
      ["Unavailable", 60_000]]);
  });

  it("counts no network, a timeout, an answer it can't read and one that breaks off as unavailable, and passes on any other failure", async () => {
    const broken: Response = new Response(new ReadableStream({ start: t => t.error(new TypeError("terminated")) }));
    const defect: RangeError = new RangeError("broken");
    const defective: Response = new Response(new ReadableStream({ start: t => t.error(defect) }));

    assert.deepEqual(await Promise.all([EventsOutcome.refusalOf(new TypeError("fetch failed")), EventsOutcome.refusalOf(new DOMException("late", "TimeoutError")), EventsOutcome.refusalOf(new Response("<html>")),
      EventsOutcome.refusalOf(FakeGitHub.json({ ...json, id: 1 })), EventsOutcome.refusalOf(broken), EventsOutcome.refusalOf(defect), EventsOutcome.refusalOf(defective)]),
      [["Unavailable", null], ["Unavailable", null], ["Unavailable", null], ["Unavailable", null], ["Unavailable", null], [defect], [defect]]);
  });

  it("counts an answer over 8 MiB as unavailable", async () => {
    assert.deepEqual(await EventsOutcome.refusalOf(new Response(new Uint8Array(8 * 1_024 * 1_024 + 1))), ["Unavailable", null]);
  });

  it("refuses a stream that isn't one", async () => {
    const github = new FakeGitHub();
    github.answer(new Response("<html>", { headers: { "Content-Type": "text/html" } }), new Response(null, { headers: { "Content-Type": "text/event-stream" } }),
      new Response(new Uint8Array([60])));
    const events = new GitHubEvents(github.fetch);

    for (let count = 0; count < 3; count++)
      await assert.rejects(events.openAsync("gho_token", "s1", signal), { name: "EventsRefusedException", refusal: "Unavailable" });
  });

  it("ends with the caller's reason when the caller stops", async () => {
    const github = new FakeGitHub();
    const stop = new AbortController();
    github.hold();

    const listing = new GitHubEvents(github.fetch).listAsync("gho_token", stop.signal);
    stop.abort(new Error("stopped"));

    await assert.rejects(listing, { message: "stopped" });
  });

  it("keeps GitHub's own words on a refusal, short and on one line, without an address, a quoted name or a number in them", async () => {
    const reasonOf = async (body: BodyInit | null): Promise<unknown> => {
      const github = new FakeGitHub();
      github.answer(new Response(body, { status: 403 }));
      return await new GitHubEvents(github.fetch).listAsync("gho_token", signal).catch((t: unknown) => t instanceof EventsRefusedException ? t.reason : t);
    };
    const defect: RangeError = new RangeError("broken");
    const failing = (error: Error): ReadableStream => new ReadableStream({ start: t => t.error(error) });

    assert.deepEqual(await Promise.all([reasonOf(JSON.stringify({ message: "Not enabled\nfor octocat/hello-world, see https://docs.github.com/rest now" })),
      reasonOf(JSON.stringify({ message: "a".repeat(400) })), reasonOf(null), reasonOf("<html>"), reasonOf(JSON.stringify({ message: 1 })), reasonOf("a".repeat(65_537)),
      reasonOf(failing(new TypeError("terminated"))), reasonOf(failing(new DOMException("late", "TimeoutError"))), reasonOf(failing(new DOMException("stopped", "AbortError"))).then(String),
      reasonOf(failing(defect)), reasonOf(JSON.stringify({ message: "You have the correct credentials, but the `octo-org` organization doesn't allow it" })),
      reasonOf(JSON.stringify({ message: "API rate limit exceeded for user ID 583231. It's 'octocat', @octocat" }))]),
      ["HTTP 403, Not enabled for … see … now", `HTTP 403, ${"a".repeat(300)}`, "HTTP 403", "HTTP 403", "HTTP 403", "HTTP 403", "HTTP 403", "HTTP 403", "AbortError: stopped", defect,
        "HTTP 403, You have the correct credentials, but the … organization doesn't allow it", "HTTP 403, API rate limit exceeded for user ID … It's …, …"]);
  });
});
