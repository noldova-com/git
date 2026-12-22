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
import { FakeGitHub } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const address: string = "https://github.com/octocat/hello-world/pull/1";
const types: readonly string[] = ["com.github.pull_request.check_suite.status.changed.v1", "com.github.pull_request.head.changed.v1",
  "com.github.pull_request.merge_conflict.v1", "com.github.pull_request.review.submitted.v1", "com.github.pull_request.state.changed.v1"];
const json = { id: "s1", resource_url: address, event_types: types, expires_at: "2027-01-16T08:00:00Z" };

async function refusalOf(response: Response | Error): Promise<readonly unknown[]> {
  const github = new FakeGitHub();
  if (response instanceof Error)
    github.fail(response);
  else
    github.answer(response);
  const error: unknown = await new GitHubEvents(github.fetch).createAsync("gho_token", address, signal).catch((t: unknown) => t);
  return error instanceof EventsRefusedException ? [error.refusal, error.retryAfter] : [error];
}

describe("GitHubEvents", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists the account's subscriptions, makes one for a pull request's five event types and opens its stream, each with the token", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ subscriptions: [json] }), FakeGitHub.json(json, 201), new Response("", { headers: { "Content-Type": "text/event-stream" } }));
    const events = new GitHubEvents(github.fetch);

    const [listed] = await events.listAsync("gho_token", signal);
    const created = await events.createAsync("gho_token", address, signal);
    const stream = await events.openAsync("gho_token", "s/1", signal);

    assert.deepEqual([listed, listed?.id, listed?.expiresAt], [created, "s1", Date.parse("2027-01-16T08:00:00Z")]);
    assert.ok(stream instanceof ReadableStream);
    assert.deepEqual(github.requests.map(t => [t.init.method ?? "GET", t.url, t.header("Authorization"), t.header("Accept"), t.init.redirect]), [
      ["GET", "https://api.github.com/event-subscriptions?per_page=100", "Bearer gho_token", "application/vnd.github+json", "manual"],
      ["POST", "https://api.github.com/event-subscriptions", "Bearer gho_token", "application/vnd.github+json", "manual"],
      ["GET", "https://api.github.com/event-subscriptions/s%2F1/events", "Bearer gho_token", "text/event-stream", "manual"]
    ]);
    assert.deepEqual(github.requests[1]?.body, { resource_url: address, event_types: types });
  });

  it("says why GitHub refused, and how long to wait", async () => {
    const reset: string = String(1_800_000_000 + 90);

    assert.deepEqual(await Promise.all([
      refusalOf(new Response(null, { status: 401 })),
      refusalOf(new Response("{}", { status: 403 })),
      refusalOf(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } })),
      refusalOf(new Response(null, { status: 404 })),
      refusalOf(new Response(null, { status: 422 })),
      refusalOf(new Response(null, { status: 429, headers: { "Retry-After": "7" } })),
      refusalOf(new Response(null, { status: 503, headers: { "Retry-After": "5", "x-ratelimit-reset": reset } })),
      refusalOf(new Response(null, { status: 500, headers: { "x-ratelimit-reset": reset } })),
      refusalOf(new Response(null, { status: 302 })),
      refusalOf(new Response(null, { status: 429, headers: { "x-ratelimit-reset": "1" } }))
    ]), [["SignedOut", null], ["NotEnabled", 86_400_000], ["Unavailable", 90_000], ["Missing", 3_600_000], ["Full", 600_000], ["Unavailable", 7_000],
      ["Unavailable", 5_000], ["Unavailable", null], ["Unavailable", null], ["Unavailable", 0]]);
  });

  it("counts no network, a timeout, an answer it can't read and one that breaks off as unavailable, and passes on any other failure", async () => {
    const broken: Response = new Response(new ReadableStream({ start: t => t.error(new TypeError("terminated")) }));
    const defect: RangeError = new RangeError("broken");
    const defective: Response = new Response(new ReadableStream({ start: t => t.error(defect) }));

    assert.deepEqual(await Promise.all([refusalOf(new TypeError("fetch failed")), refusalOf(new DOMException("late", "TimeoutError")), refusalOf(new Response("<html>")),
      refusalOf(FakeGitHub.json({ ...json, id: 1 })), refusalOf(broken), refusalOf(defect), refusalOf(defective)]),
      [["Unavailable", null], ["Unavailable", null], ["Unavailable", null], ["Unavailable", null], ["Unavailable", null], [defect], [defect]]);
  });

  it("counts an answer over 8 MiB as unavailable", async () => {
    assert.deepEqual(await refusalOf(new Response(new Uint8Array(8 * 1_024 * 1_024 + 1))), ["Unavailable", null]);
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
});
