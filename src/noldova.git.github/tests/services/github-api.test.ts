/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { GitHubUnreachableException } from "../../src/exceptions/github-unreachable.exception.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { ApiOutcome } from "../fixtures/api-outcome.fixture.ts";
import { FakeGitHub } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const issue = { number: 1, title: "Found a bug" };
const moved: string = "GitHub answered that this was moved to an address the module doesn't follow. If the repository was renamed or transferred, update the remote to its new address.";

describe("GitHubApi", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks GitHub's API with the token, and answers a read again from the cache for a minute without asking", async () => {
    const github = new FakeGitHub();
    github.answer(ApiOutcome.tagged(issue, "\"a\""));
    const api = new GitHubApi(github.fetch);

    const first = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    vi.advanceTimersByTime(59_999);
    const again = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);

    assert.deepEqual([first?.toJson(), again?.toJson(), github.urls()], [issue, issue, ["https://api.github.com/repos/octocat/hello-world/issues/1"]]);
    assert.deepEqual([github.requests[0]?.header("Authorization"), github.requests[0]?.header("Accept"), github.requests[0]?.header("If-None-Match")],
      ["Bearer gho_token", "application/vnd.github+json", null]);
  });

  it("asks GitHub again within the minute for an outdated repository's answers, also for one asked for before that, and for no other's", async () => {
    const github = new FakeGitHub();
    const other: string = "/repos/octocat/hello-world-2/issues/1";
    github.answer(ApiOutcome.tagged(issue, "\"a\""), ApiOutcome.tagged(issue, "\"b\""), new Response(null, { status: 304 }), new Response(null, { status: 304 }));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    await api.getAsync("github.com", other, "gho_token", signal);
    api.outdate("github.com", "/repos/Octocat/Hello-World");
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    vi.advanceTimersByTime(1);
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    await api.getAsync("github.com", other, "gho_token", signal);

    assert.deepEqual(github.requests.map(t => t.header("If-None-Match")), [null, null, "\"a\"", "\"a\""]);
  });

  it("asks GitHub again within the minute for a fresh read, with the kept answer's tag, reusing it only when GitHub says nothing changed", async () => {
    const github = new FakeGitHub();
    const changed = { ...issue, title: "Found a bug, again" };
    github.answer(ApiOutcome.tagged(issue, "\"a\""), new Response(null, { status: 304 }), ApiOutcome.tagged(changed, "\"b\""));
    const api = new GitHubApi(github.fetch);

    const answers: unknown[] = [];
    for (const isFresh of [false, true, true, false])
      answers.push((await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal, isFresh))?.toJson());

    assert.deepEqual(answers, [issue, issue, changed, changed]);
    assert.deepEqual(github.requests.map(t => t.header("If-None-Match")), [null, "\"a\"", "\"a\""]);
  });

  it("asks again after a minute with the answer's tag, reuses the kept answer when nothing changed, and keeps a changed one", async () => {
    const github = new FakeGitHub();
    const changed = { ...issue, title: "Found a bug, again" };
    github.answer(ApiOutcome.tagged(issue, "\"a\""), new Response(null, { status: 304 }), ApiOutcome.tagged(changed, "\"b\""));
    const api = new GitHubApi(github.fetch);

    const answers: unknown[] = [];
    for (const wait of [60_000, 60_000, 0, 0]) {
      answers.push((await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal))?.toJson());
      vi.advanceTimersByTime(wait);
    }

    assert.deepEqual(answers, [issue, issue, changed, changed]);
    assert.deepEqual(github.requests.map(t => t.header("If-None-Match")), [null, "\"a\"", "\"a\""]);
  });

  it("asks without a tag when the kept answer had none, and fails a not-modified answer it has nothing kept for", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(issue), FakeGitHub.json(issue), new Response(null, { status: 304 }));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    vi.advanceTimersByTime(60_000);
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    const unkept = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/2", "gho_token", signal).then(() => null, (error: unknown) => ApiOutcome.codeOf(error));

    assert.deepEqual([github.requests.map(t => t.header("If-None-Match")), unkept], [[null, null, null], FailureCode.Unavailable]);
  });

  it("keeps each token's answers apart, so one account never sees another's, and each keeps its tags while reads alternate between them", async () => {
    const github = new FakeGitHub();
    github.answer(ApiOutcome.tagged(issue, "\"a\""), FakeGitHub.json(issue, 404), new Response(null, { status: 304 }), ApiOutcome.tagged(issue, "\"b\""));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    const other = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_other", signal);
    vi.advanceTimersByTime(61_000);
    const again = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    const otherAgain = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_other", signal);

    assert.deepEqual([other, again?.readString("title"), otherAgain?.readString("title")], [null, "Found a bug", "Found a bug"]);
    assert.deepEqual(github.requests.map(t => [t.header("Authorization"), t.header("If-None-Match")]),
      [["Bearer gho_token", null], ["Bearer gho_other", null], ["Bearer gho_token", "\"a\""], ["Bearer gho_other", null]]);
  });

  it("lets go of the answers of a token no account holds, keeping no answer that lands after, and keeps the others'", async () => {
    const github = new FakeGitHub();
    github.answer(ApiOutcome.tagged(issue, "\"k\""));
    const release = github.hold();
    github.answer(ApiOutcome.tagged(issue, "\"c\""));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/kept/issues/1", "gho_kept", signal);
    const dropped = api.getAsync("github.com", "/repos/octocat/private/issues/1", "gho_gone", signal);
    api.keepOnly(t => t === "gho_kept");
    release(ApiOutcome.tagged({ ...issue, title: "Private" }, "\"p\""));
    await dropped;
    await api.getAsync("github.com", "/repos/octocat/kept/issues/1", "gho_kept", signal);
    vi.advanceTimersByTime(61_000);
    await api.getAsync("github.com", "/repos/octocat/private/issues/1", "gho_gone", signal);

    assert.deepEqual(github.requests.map(t => [t.url.slice("https://api.github.com/repos/octocat/".length), t.header("If-None-Match")]), [
      ["kept/issues/1", null], ["private/issues/1", null], ["private/issues/1", null]
    ]);
  });

  it("lets go of the body of each answer it doesn't read: not found, refused, rate limited and failed", async () => {
    const github = new FakeGitHub();
    const unread: readonly Response[] = [FakeGitHub.json({ message: "Not Found" }, 404),
      FakeGitHub.json({ message: "Bad credentials" }, 401), FakeGitHub.json({ message: "Slow down" }, 429), FakeGitHub.json({ message: "Server Error" }, 502),
      FakeGitHub.json({ message: "Not Found" }, 404), FakeGitHub.json({ message: "Validation Failed" }, 422)];
    github.answer(...unread, new Response(null, { status: 404 }));
    const api = new GitHubApi(github.fetch);

    const outcomes: unknown[] = [];
    for (let index = 0; index < 4; index++)
      outcomes.push(await api.getAsync("github.com", `/repos/octocat/hello-world/issues/${index + 2}`, `gho_${index}`, signal).then(t => t, (error: unknown) => ApiOutcome.codeOf(error)));
    for (let index = 0; index < 2; index++)
      outcomes.push(await api.postAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", { title: "Fix" }, signal).then(t => t, (error: unknown) => ApiOutcome.codeOf(error)));
    outcomes.push(await api.getAsync("github.com", "/repos/octocat/hello-world/issues/9", "gho_token", signal));

    assert.deepEqual(outcomes, [null, FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.NotFound, FailureCode.Conflict,
      null]);
    assert.deepEqual(unread.map(t => t.bodyUsed), unread.map(() => true));
  });

  it("keeps no answer longer than 256 KiB, and drops what it kept for that address", async () => {
    const github = new FakeGitHub();
    const large = { ...issue, body: "x".repeat(262_144) };
    github.answer(ApiOutcome.tagged(issue, "\"a\""), ApiOutcome.tagged(large, "\"b\""), ApiOutcome.tagged(issue, "\"c\""));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/items/1", "gho_token", signal);
    vi.advanceTimersByTime(60_000);
    const read = await api.getAsync("github.com", "/items/1", "gho_token", signal);
    await api.getAsync("github.com", "/items/1", "gho_token", signal);

    assert.deepEqual([read?.readString("body").length, github.requests.map(t => t.header("If-None-Match"))], [262_144, [null, "\"a\"", null]]);
  });

  it("names when GitHub's rate limit resets, in its message and as data in its details, for a 403 with no requests left or a 429, or a minute later when it names none, and calls any other 403 a refusal", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ message: "API rate limit exceeded" }, 403, { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1800003600" }),
      FakeGitHub.json({ message: "Too many requests" }, 429), FakeGitHub.json({ message: "Forbidden" }, 403, { "X-RateLimit-Remaining": "7699" }),
      FakeGitHub.json({ message: "API rate limit exceeded" }, 429, { "X-RateLimit-Reset": "soon" }),
      FakeGitHub.json({ message: "You have exceeded a secondary rate limit" }, 403, { "X-RateLimit-Remaining": "4000", "X-RateLimit-Reset": "1800003600" }),
      FakeGitHub.json({ message: "Too many requests" }, 429, { "X-RateLimit-Remaining": "4000", "X-RateLimit-Reset": "1800003600" }),
      FakeGitHub.json({ message: "x".repeat(65_536) }, 403));
    const api = new GitHubApi(github.fetch);
    const failures: unknown[] = [];

    for (let index = 0; index < 7; index++)
      failures.push(await api.getAsync("github.com", `/items/${index}`, `gho_${index}`, signal).then(() => null, (error: unknown) => error instanceof MethodFailureException
        ? [error.failure.code, error.failure.message, error.failure.details ?? null] : null));

    const inAMinute = [FailureCode.Unavailable, "GitHub's rate limit for this account is used up until 2027-01-15T08:01:00.000Z.", { rateLimitedUntil: 1_800_000_060_000 }];
    const refused = [FailureCode.Unavailable, "GitHub refused the request (403).", null];
    assert.deepEqual(failures, [
      [FailureCode.Unavailable, "GitHub's rate limit for this account is used up until 2027-01-15T09:00:00.000Z.", { rateLimitedUntil: 1_800_003_600_000 }],
      inAMinute, refused, inAMinute, inAMinute, inAMinute, refused
    ]);
  });

  const outcomeOf = (asked: Promise<{ toJson(): unknown } | null>): Promise<unknown> => asked.then(t => t?.toJson(), (error: unknown) =>
    error instanceof MethodFailureException ? error.failure.details : error);
  const paths = (github: FakeGitHub): readonly string[] => github.urls().map(t => t.slice("https://api.github.com".length));

  it("reads nothing more with a token whose hourly limit is used up until it resets, apart from a search, GraphQL and other tokens, and reads again then or once the token was let go of",
    async () => {
      const github = new FakeGitHub();
      const spent = { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1800000030" };
      const data = { data: { viewer: null } };
      github.answer(ApiOutcome.tagged(issue, "\"a\""), FakeGitHub.json({ message: "API rate limit exceeded" }, 403, spent), FakeGitHub.json(issue), FakeGitHub.json(data),
        FakeGitHub.json(issue), FakeGitHub.json(issue), FakeGitHub.json({ message: "API rate limit exceeded" }, 403, { ...spent, "X-RateLimit-Reset": "1800000090" }),
        FakeGitHub.json(issue));
      const api = new GitHubApi(github.fetch);
      const read = (path: string, token: string = "gho_token"): Promise<unknown> => outcomeOf(api.getAsync("github.com", path, token, signal));
      const refused = { rateLimitedUntil: 1_800_000_030_000 };

      const before = [await read("/items/1"), await read("/items/2")];
      const during = [await read("/items/3"), await read("/items/1"), await read("/search/issues?q=1"), await outcomeOf(api.queryAsync("gho_token", "query", {}, signal)),
        await read("/items/3", "gho_other")];
      vi.advanceTimersByTime(30_000);
      const after = [await read("/items/3"), await read("/items/4")];
      api.keepOnly(() => false);
      const anew = await read("/items/4");

      assert.deepEqual([before, during, after, anew], [[issue, refused], [refused, issue, issue, data, issue], [issue, { rateLimitedUntil: 1_800_000_090_000 }], issue]);
      assert.deepEqual(paths(github), ["/items/1", "/items/2", "/search/issues?q=1", "/graphql", "/items/3", "/items/3", "/items/4", "/items/4"]);
    });

  it.each([
    ["a read", "/items/1", 403, { message: "You have exceeded a secondary rate limit" }], ["a search", "/search/issues?q=1", 429, { message: "Too many requests" }],
    ["GraphQL, with a status", null, 403, { message: "You have exceeded a secondary rate limit" }],
    ["GraphQL, in its answer", null, 200, { errors: [{ type: "OTHER" }, { message: null }, { message: "You have exceeded a secondary rate limit" }] }],
    ["GraphQL, in its answer with a limit's type", null, 200, { errors: [{ type: "RATE_LIMITED", message: "You have exceeded a secondary rate limit" }] }]
  ] as const)("asks nothing more with a token once GitHub refused %s for the limit all its requests share, neither reads, searches nor GraphQL, until a minute is over",
    async (_name, path, status, body) => {
      const github = new FakeGitHub();
      const left = { "X-RateLimit-Remaining": "4000", "X-RateLimit-Reset": "1800003600" };
      const data = { data: { viewer: null } };
      github.answer(FakeGitHub.json(body, status, left), FakeGitHub.json(issue), FakeGitHub.json(issue), FakeGitHub.json(issue), FakeGitHub.json(data));
      const api = new GitHubApi(github.fetch);
      const query = (): Promise<unknown> => outcomeOf(api.queryAsync("gho_token", "query", {}, signal));
      const read = (at: string, token: string = "gho_token"): Promise<unknown> => outcomeOf(api.getAsync("github.com", at, token, signal));
      const all = async (): Promise<readonly unknown[]> => [await read("/items/2"), await read("/search/issues?q=2"), await query()];
      const refused = { rateLimitedUntil: 1_800_000_060_000 };

      const first = Object.isNull(path) ? await query() : await read(path);
      const during = [await all(), await read("/items/2", "gho_other")];
      vi.advanceTimersByTime(60_000);

      assert.deepEqual([first, during, await all()], [refused, [[refused, refused, refused], issue], [issue, issue, data]]);
      assert.equal(github.requests.length, 5);
    });

  it("doesn't take a search's own limit for the account's, so a fresh read after a search asks GitHub", async () => {
    const github = new FakeGitHub();
    const changed = { ...issue, title: "Found a bug, again" };
    github.answer(ApiOutcome.tagged(issue, "\"a\""), FakeGitHub.json(issue, 200, { "X-RateLimit-Remaining": "29", "X-RateLimit-Reset": "1800000060" }),
      FakeGitHub.json(changed));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/items/1", "gho_token", signal);
    await api.getAsync("github.com", "/search/issues?q=1", "gho_token", signal);

    assert.deepEqual((await api.getAsync("github.com", "/items/1", "gho_token", signal, true))?.toJson(), changed);
  });

  it("names the time a Retry-After asks for, for a 429 or a 403 that carries one, ahead of the rate limit's reset", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ message: "Too many requests" }, 429, { "Retry-After": "30", "X-RateLimit-Reset": "1800003600" }),
      FakeGitHub.json({ message: "You have exceeded a secondary rate limit" }, 403, { "Retry-After": "60", "X-RateLimit-Remaining": "4000" }),
      FakeGitHub.json({ message: "Too many requests" }, 429, { "Retry-After": "later", "X-RateLimit-Reset": "1800003600" }));
    const api = new GitHubApi(github.fetch);
    const details: unknown[] = [];

    for (let index = 0; index < 3; index++)
      details.push(await api.getAsync("github.com", `/items/${index}`, `gho_${index}`, signal).then(() => null, (error: unknown) => error instanceof MethodFailureException
        ? error.failure.details ?? null : null));

    assert.deepEqual(details, [{ rateLimitedUntil: 1_800_000_030_000 }, { rateLimitedUntil: 1_800_000_060_000 }, { rateLimitedUntil: 1_800_003_600_000 }]);
  });

  it("answers even a fresh read from what it kept while the token has under 100 requests left before the reset, and asks again once the limit resets", async () => {
    const github = new FakeGitHub();
    const changed = { ...issue, title: "Found a bug, again" };
    github.answer(FakeGitHub.json(issue, 200, { ETag: "\"a\"", "X-RateLimit-Remaining": "99", "X-RateLimit-Reset": "1800000600" }),
      FakeGitHub.json(changed, 200, { ETag: "\"b\"", "X-RateLimit-Remaining": "5000", "X-RateLimit-Reset": "1800004200" }));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    vi.advanceTimersByTime(120_000);
    const held = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal, true);
    vi.advanceTimersByTime(480_000);
    const read = await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal, true);

    assert.deepEqual([held?.toJson(), read?.toJson(), github.requests.length], [issue, changed, 2]);
  });

  it("forgets a token's rate limit along with its answers once no account holds it, so a fresh read asks GitHub again, and keeps a held token's", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(issue, 200, { ETag: "\"k\"", "X-RateLimit-Remaining": "99", "X-RateLimit-Reset": "1800000600" }),
      FakeGitHub.json(issue, 200, { ETag: "\"a\"", "X-RateLimit-Remaining": "99", "X-RateLimit-Reset": "1800000600" }),
      FakeGitHub.json(issue, 200, { ETag: "\"b\"" }), FakeGitHub.json(issue, 200, { ETag: "\"c\"" }));
    const api = new GitHubApi(github.fetch);

    await api.getAsync("github.com", "/repos/octocat/kept/issues/1", "gho_kept", signal);
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    api.keepOnly(t => t === "gho_kept");
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal);
    vi.advanceTimersByTime(120_000);
    await api.getAsync("github.com", "/repos/octocat/kept/issues/1", "gho_kept", signal, true);
    await api.getAsync("github.com", "/repos/octocat/hello-world/issues/1", "gho_token", signal, true);

    assert.deepEqual(github.requests.map(t => [t.url.slice("https://api.github.com/repos/octocat/".length), t.header("If-None-Match")]), [
      ["kept/issues/1", null], ["hello-world/issues/1", null], ["hello-world/issues/1", null], ["hello-world/issues/1", "\"b\""]
    ]);
  });

  it("keeps the last 1,000 answers it read, dropping the one read longest ago", async () => {
    const github = new FakeGitHub();
    for (let index = 0; index <= 1_001; index++)
      github.answer(ApiOutcome.tagged({ number: index }, `"${index}"`));
    const api = new GitHubApi(github.fetch);

    for (let index = 0; index < 1_000; index++)
      await api.getAsync("github.com", `/items/${index}`, "gho_token", signal);
    await api.getAsync("github.com", "/items/0", "gho_token", signal);
    await api.getAsync("github.com", "/items/1000", "gho_token", signal);
    const before: number = github.requests.length;
    await api.getAsync("github.com", "/items/0", "gho_token", signal);
    await api.getAsync("github.com", "/items/2", "gho_token", signal);
    await api.getAsync("github.com", "/items/1", "gho_token", signal);

    assert.deepEqual([before, github.urls().slice(before)], [1_001, ["https://api.github.com/items/1"]]);
  });

  it("answers a list as its items, and null for what GitHub can't show", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json([issue]), FakeGitHub.json({ message: "Not Found" }, 404));
    const api = new GitHubApi(github.fetch);

    const list = await api.getAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", signal);
    const missing = await api.getAsync("github.com", "/repos/octocat/hidden/issues/1", "gho_token", signal);

    assert.deepEqual([list?.toJson(), missing], [{ items: [issue] }, null]);
  });

  it("fails as Unauthorized for a token GitHub refuses, Unavailable for a refusal, an unreadable answer or no network, and DeadlineExceeded for a timeout", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ message: "Bad credentials" }, 401), FakeGitHub.json({ message: "Server Error" }, 502), new Response("<html>"),
      new Response("null"));
    github.fail(new TypeError("fetch failed"));
    github.fail(new DOMException("The operation timed out.", "TimeoutError"));
    const api = new GitHubApi(github.fetch);
    const failures: (string | null)[] = [];
    const messages: string[] = [];

    for (let index = 0; index < 6; index++) {
      const failure: unknown = await api.getAsync("github.com", `/items/${index}`, "gho_token", signal).then(() => null, (error: unknown) => error);
      failures.push(ApiOutcome.codeOf(failure));
      messages.push(failure instanceof MethodFailureException ? failure.failure.message : "");
    }

    assert.deepEqual(failures, [FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable,
      FailureCode.DeadlineExceeded]);
    assert.equal(messages[1], "GitHub refused the request (502).");
  });

  it("passes on a failure that is neither the network's nor the answer's, rather than calling GitHub unreachable or its answer unreadable", async () => {
    const github = new FakeGitHub();
    const unexpected = new RangeError("Unexpected.");
    github.fail(unexpected);
    const api = new GitHubApi(github.fetch);

    const failure: unknown = await api.getAsync("github.com", "/items/1", "gho_token", signal).then(() => null, (error: unknown) => error);

    assert.equal(failure, unexpected);
    assert.throws(() => GitHubApi.read(() => {
      throw unexpected;
    }), unexpected);
  });

  it("passes on the caller's cancel as it is, not as a network failure", async () => {
    const github = new FakeGitHub();
    const release = github.hold();
    const api = new GitHubApi(github.fetch);
    const waiting = new AbortController();

    const cancelled = api.getAsync("github.com", "/items/1", "gho_token", waiting.signal).then(() => null, (error: unknown) => error);
    waiting.abort(new Error("Stopped."));
    release(FakeGitHub.json(issue));

    assert.equal(String(await cancelled), "Error: Stopped.");
  });

  it("fails as Unavailable when an answer breaks off while it is read and DeadlineExceeded when it times out, and passes on another failure of the read", async () => {
    const unexpected = new RangeError("Unexpected.");
    const broken = (error: Error): Response => new Response(new ReadableStream<Uint8Array>({ pull: controller => controller.error(error) }));
    const github = new FakeGitHub();
    github.answer(broken(new TypeError("terminated")), broken(new DOMException("The operation timed out.", "TimeoutError")), broken(new TypeError("terminated")),
      broken(unexpected));
    const api = new GitHubApi(github.fetch);

    const terminated: unknown = await api.getAsync("github.com", "/items/1", "gho_token", signal).then(() => null, (error: unknown) => error);
    const timedOut: unknown = await api.getAsync("github.com", "/items/2", "gho_token", signal).then(() => null, (error: unknown) => error);
    const posted: unknown = await api.postAsync("github.com", "/items", "gho_token", { title: "Found a bug" }, signal).then(() => null, (error: unknown) => error);
    const failed: unknown = await api.getAsync("github.com", "/items/3", "gho_token", signal).then(() => null, (error: unknown) => error);

    assert.deepEqual([ApiOutcome.codeOf(terminated), ApiOutcome.codeOf(timedOut), ApiOutcome.codeOf(posted)], [FailureCode.Unavailable, FailureCode.DeadlineExceeded, FailureCode.Unavailable]);
    assert.equal(terminated instanceof MethodFailureException ? terminated.failure.message : "", "GitHub couldn't be reached.");
    assert.deepEqual([terminated, timedOut, posted].map(t => t instanceof GitHubUnreachableException), [true, true, true]);
    assert.equal(failed, unexpected);
  });

  it("tells a failure GitHub answered from one that never reached it by its type, not its text", () => {
    const sameText = GitHubApi.failure(FailureCode.Unavailable, "GitHub couldn't be reached.");

    assert.deepEqual([GitHubApi.isAnswered(sameText), GitHubApi.isAnswered(new GitHubUnreachableException(FailureCode.Unavailable)), GitHubApi.isAnswered(new RangeError("Unexpected."))],
      [true, false, false]);
  });

  it("reads an answer of 8 MiB, and fails one past it as Unavailable, letting go of the rest of its body", async () => {
    const limit: number = 8 * 1_024 * 1_024;
    const answerOf = (size: number): Response => new Response(`{"text":"${"x".repeat(size - 11)}"}`);
    const over: Response = answerOf(limit + 1);
    const github = new FakeGitHub();
    github.answer(answerOf(limit), over);
    const api = new GitHubApi(github.fetch);

    const read = await api.getAsync("github.com", "/items/1", "gho_token", signal);
    const failure: unknown = await api.getAsync("github.com", "/items/2", "gho_token", signal).then(() => null, (error: unknown) => error);

    assert.deepEqual([read?.readString("text").length, ApiOutcome.codeOf(failure), failure instanceof MethodFailureException ? failure.failure.message : null, over.bodyUsed],
      [limit - 11, FailureCode.Unavailable, "GitHub's answer is over 8 MiB, more than the module reads.", true]);
  });

  it("ends with the caller's reason when the caller stops it and the answer's read breaks off", async () => {
    const reading = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      pull: controller => {
        reading.abort(new Error("Stopped while reading."));
        controller.error(new TypeError("terminated"));
      }
    }, { highWaterMark: 0 });
    const api = new GitHubApi(() => Promise.resolve(new Response(body)));

    const stopped: unknown = await api.getAsync("github.com", "/items/1", "gho_token", reading.signal).then(() => null, (error: unknown) => error);

    assert.deepEqual(stopped, new Error("Stopped while reading."));
  });

  it("posts JSON with the token, answers GitHub's reply, and fails a missing repository as NotFound and a refused one as Conflict", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(issue, 201), FakeGitHub.json({ message: "Not Found" }, 404), FakeGitHub.json({ message: "Validation Failed" }, 422));
    const api = new GitHubApi(github.fetch);
    const body = { title: "Add a feature", head: "feature", base: "main", draft: false };

    const created = await api.postAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", body, signal);
    const failures = [await api.postAsync("github.com", "/repos/octocat/hidden/pulls", "gho_token", body, signal).then(() => null, (error: unknown) => ApiOutcome.codeOf(error)),
      await api.postAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", body, signal).then(() => null, (error: unknown) => ApiOutcome.codeOf(error))];

    assert.deepEqual([created.toJson(), failures], [issue, [FailureCode.NotFound, FailureCode.Conflict]]);
    assert.deepEqual([github.requests[0]?.init.method, github.requests[0]?.body, github.requests[0]?.header("Content-Type"), github.requests[0]?.header("Authorization")],
      ["POST", body, "application/json", "Bearer gho_token"]);
  });

  it("follows GitHub's 301 for a renamed repository by hand when it stays on GitHub's API over HTTPS, with the token, and reads the answer", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({}, 301, { Location: "https://api.github.com/repositories/1296269" }), FakeGitHub.json(issue),
      FakeGitHub.json({}, 301, { Location: "/repositories/1296269/pulls?state=open" }), FakeGitHub.json([]));
    const api = new GitHubApi(github.fetch);

    const reads = [await api.getAsync("github.com", "/repos/octocat/hello-world", "gho_token", signal), await api.getAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", signal)];

    assert.deepEqual([reads.map(t => t?.toJson()), github.urls(), github.requests.map(t => [t.init.redirect, t.header("Authorization")])], [[issue, { items: [] }],
      ["https://api.github.com/repos/octocat/hello-world", "https://api.github.com/repositories/1296269", "https://api.github.com/repos/octocat/hello-world/pulls",
        "https://api.github.com/repositories/1296269/pulls?state=open"], [0, 1, 2, 3].map(() => ["manual", "Bearer gho_token"])]);
  });

  it("asks GitHub each time it confirms an answer, with the tag of the one before, and only while it may, the request after a redirect included", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(issue, 200, { ETag: "\"a\"" }), FakeGitHub.json({}, 301, { Location: "/repositories/1296269" }), new Response(null, { status: 304 }));
    const api = new GitHubApi(github.fetch);
    const asked: string[] = [];
    const confirmAsync = async (most: number): Promise<unknown> => (await api.confirmAsync("github.com", "/repos/octocat/hello-world", "gho_token", signal,
      t => asked.length < most && asked.push(t) > 0))?.toJson();

    assert.deepEqual([await confirmAsync(1), await confirmAsync(3), await confirmAsync(3)], [issue, issue, undefined]);
    assert.deepEqual(asked, ["gho_token", "gho_token", "gho_token"]);
    assert.deepEqual(github.requests.map(t => t.header("If-None-Match")), [null, "\"a\"", "\"a\""]);
  });

  it("refuses a read's redirect to another host, to plain HTTP, with credentials or without a target, so the token stays on GitHub's API, and says the repository moved", async () => {
    const targets = [{ Location: "https://api.fabrikam.test/repos/octocat/hello-world" }, { Location: "http://api.github.com/repositories/1296269" },
      { Location: "https://monalisa@api.github.com/repositories/1296269" },
      { Location: "https://:x@api.github.com/repositories/1296269" }, {}];
    const github = new FakeGitHub();
    github.answer(...targets.map(t => FakeGitHub.json({}, 301, t)));
    const api = new GitHubApi(github.fetch);

    const failures: (readonly string[] | null)[] = [];
    for (const name of ["one", "two", "three", "four", "five"])
      failures.push(await api.getAsync("github.com", `/repos/octocat/${name}`, "gho_token", signal).then(() => null, (error: unknown) => ApiOutcome.failureOf(error)));

    assert.deepEqual([failures, github.urls()], [targets.map(() => [FailureCode.Unavailable, moved]),
      ["one", "two", "three", "four", "five"].map(t => `https://api.github.com/repos/octocat/${t}`)]);
  });

  it("asks a GitHub Enterprise server's API under /api/v3 for a read and a post, follows a redirect on that server, and refuses one to github.com's API or "
    + "another port", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({}, 301, { Location: "https://ghe.example.com:8443/api/v3/repositories/1296269" }), FakeGitHub.json(issue),
      FakeGitHub.json(issue, 201), ...["https://api.github.com/repositories/1296269", "https://ghe.example.com/api/v3/repositories/1296269"]
        .map(t => FakeGitHub.json({}, 301, { Location: t })));
    const api = new GitHubApi(github.fetch);

    const read = await api.getAsync("ghe.example.com:8443", "/repos/octocat/hello-world", "ghp_token", signal);
    const posted = await api.postAsync("ghe.example.com:8443", "/repos/octocat/hello-world/pulls", "ghp_token", { title: "Fix" }, signal);
    const failures = [await api.getAsync("ghe.example.com:8443", "/repos/octocat/one", "ghp_token", signal).then(() => null, (error: unknown) => ApiOutcome.failureOf(error)),
      await api.getAsync("ghe.example.com:8443", "/repos/octocat/two", "ghp_token", signal).then(() => null, (error: unknown) => ApiOutcome.failureOf(error))];

    assert.deepEqual([read?.toJson(), posted.toJson(), failures], [issue, issue, [[FailureCode.Unavailable, moved], [FailureCode.Unavailable, moved]]]);
    assert.deepEqual(github.urls(), ["https://ghe.example.com:8443/api/v3/repos/octocat/hello-world", "https://ghe.example.com:8443/api/v3/repositories/1296269",
      "https://ghe.example.com:8443/api/v3/repos/octocat/hello-world/pulls", "https://ghe.example.com:8443/api/v3/repos/octocat/one",
      "https://ghe.example.com:8443/api/v3/repos/octocat/two"]);
  });

  it("follows only one redirect, refusing a second one on GitHub's API and saying the repository moved", async () => {
    const github = new FakeGitHub();
    github.answer(...[1, 2].map(t => FakeGitHub.json({}, 301, { Location: `https://api.github.com/repositories/${t}` })), FakeGitHub.json(issue));
    const api = new GitHubApi(github.fetch);

    const failure = await api.getAsync("github.com", "/repos/octocat/hello-world", "gho_token", signal).then(() => null, (error: unknown) => ApiOutcome.failureOf(error));

    assert.deepEqual([failure, github.urls()], [[FailureCode.Unavailable, moved], ["https://api.github.com/repos/octocat/hello-world",
      "https://api.github.com/repositories/1"]]);
  });

  it("follows no post's redirect, even on GitHub's API, so the body goes nowhere else, and says the repository moved", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({}, 307, { Location: "https://api.github.com/repositories/1296269/pulls" }),
      FakeGitHub.json({}, 308, { Location: "https://api.fabrikam.test/repos/octocat/hello-world/pulls" }));
    const api = new GitHubApi(github.fetch);

    const failures: (readonly string[] | null)[] = [];
    for (let i = 0; i < 2; i++)
      failures.push(await api.postAsync("github.com", "/repos/octocat/hello-world/pulls", "gho_token", { title: "Add a feature" }, signal).then(() => null, (error: unknown) => ApiOutcome.failureOf(error)));

    assert.deepEqual([failures, github.urls(), github.requests.map(t => t.init.redirect)], [[[FailureCode.Unavailable, moved],
      [FailureCode.Unavailable, moved]], ["https://api.github.com/repos/octocat/hello-world/pulls", "https://api.github.com/repos/octocat/hello-world/pulls"],
      ["manual", "manual"]]);
  });
});
