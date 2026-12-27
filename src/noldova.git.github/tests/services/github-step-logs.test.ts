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
import { HostActivityReference, HostStepLog, ReferenceKind, StepLogOutcome, StepLogQuery } from "@noldova/git.hosting.protocol";
import { describe, it, onTestFinished, vi } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubStepLogs } from "../../src/services/github-step-logs.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const asked = "https://api.github.com/repos/octocat/hello-world/actions/jobs/8/steps/4/logs";
const stored = "https://productionresultssa2.blob.core.windows.net/actions-results/log.txt?sig=secret";
const query: StepLogQuery = new StepLogQuery(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7"), "8", 4);
const limit = 4 * 1_024 * 1_024;
const range = `bytes 10-${limit + 9}/${limit + 10}`;

class StoredBody {
  public readonly response: Response;
  private cancelled = false;

  public constructor(status: number, chunk: Uint8Array, headers: Readonly<Record<string, string>> = { "Content-Length": "1" }) {
    const body = new ReadableStream<Uint8Array>({
      pull: controller => controller.enqueue(chunk),
      cancel: () => {
        this.cancelled = true;
      }
    });
    this.response = new Response(body, { status, headers });
  }

  public get isCancelled(): boolean {
    return this.cancelled;
  }
}

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly logs: GitHubStepLogs;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.logs = new GitHubStepLogs(this.github.fetch, new GitHubApi(this.github.fetch), this.signIn);
  }

  public readAsync(): Promise<HostStepLog | null> {
    return this.logs.readAsync(query, signal);
  }

  public failAsync(): Promise<unknown> {
    return this.readAsync().then(() => null, Rig.failureOf);
  }

  public static failureOf(error: unknown): unknown {
    return error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : error;
  }

  public static to(address: string | null, status: number = 302): Response {
    return new Response(null, { status, headers: Object.isNull(address) ? {} : { Location: address } });
  }
}

describe("GitHubStepLogs", () => {
  it("asks GitHub for the step's log with the token, and reads it where GitHub sends it with neither the token nor a referrer", async () => {
    const rig = new Rig();
    rig.github.answer(Rig.to(stored), new Response("2026-12-24T16:05:00.7653278Z ##[error]Exit code 1.\n"));

    const log: HostStepLog | null = await rig.readAsync();

    assert.deepEqual(log, new HostStepLog(StepLogOutcome.Read, "Exit code 1.", [1]));
    assert.deepEqual(rig.github.urls(), [asked, stored]);
    assert.equal(rig.github.requests[0]?.header("Authorization"), "Bearer gho_token");
    assert.deepEqual([Object.keys(rig.github.requests[1]?.init.headers ?? {}), rig.github.requests[1]?.init.redirect, JSON.stringify(rig.github.requests[1]?.init).includes("gho_token")],
      [["User-Agent"], "manual", false]);
  });

  it("reads from the servers GitHub documents for logs, and goes nowhere else, answering that the log is elsewhere", async () => {
    const read = ["https://results-receiver.actions.githubusercontent.com/log", "https://abc.blob.core.windows.net/log", "HTTPS://ABC.BLOB.CORE.WINDOWS.NET/log"];
    const refused = ["http://abc.blob.core.windows.net/log", "https://abc.blob.core.windows.net:8443/log", "https://user@abc.blob.core.windows.net/log",
      "https://:secret@abc.blob.core.windows.net/log", "https://blob.core.windows.net/log", "https://a.b.blob.core.windows.net/log", "https://abc.blob.core.windows.net.example.com/log",
      "https://abc.blob.core.windows.net./log", "https://example.com/abc.blob.core.windows.net", "https://actions.githubusercontent.com/log", "https://127.0.0.1/log", "file:///etc/hosts", "https://["];

    const outcomes: (string | undefined)[] = [];
    for (const address of [...read, ...refused]) {
      const rig = new Rig();
      rig.github.answer(Rig.to(address), new Response("x"));
      outcomes.push(`${(await rig.readAsync())?.outcome} ${rig.github.requests.length}`);
    }

    assert.deepEqual(outcomes, [...read.map(() => "Read 2"), ...refused.map(() => "Elsewhere 1")]);
  });

  it("follows no second redirect from the storage server", async () => {
    const rig = new Rig();
    rig.github.answer(Rig.to(stored), Rig.to("https://abc.blob.core.windows.net/other"), new Response("x"));

    assert.deepEqual([await rig.readAsync(), rig.github.requests.length], [new HostStepLog(StepLogOutcome.Elsewhere), 2]);
  });

  it("follows a renamed repository on GitHub's API once, with the token, before the log", async () => {
    const moved = "https://api.github.com/repositories/1/actions/jobs/8/steps/4/logs";
    const rig = new Rig();
    rig.github.answer(Rig.to(moved, 301), Rig.to(stored), new Response("x"));
    const again = new Rig();
    again.github.answer(Rig.to(moved, 301), Rig.to(moved, 301));

    assert.equal((await rig.readAsync())?.text, "x");
    assert.deepEqual(rig.github.requests.map(t => t.header("Authorization")), ["Bearer gho_token", "Bearer gho_token", null]);
    assert.deepEqual([(await again.failAsync() as readonly unknown[])[0], again.github.requests.length], [FailureCode.Unavailable, 2]);
  });

  it("answers that there is no log when GitHub or its storage has none, as for a step that runs, was skipped or is too old", async () => {
    const outcomes: unknown[] = [];
    for (const answers of [[FakeGitHub.json({}, 404)], [FakeGitHub.json({}, 410)], [Rig.to(stored), new Response("", { status: 404 })], [Rig.to(stored), new Response("", { status: 410 })]]) {
      const rig = new Rig();
      rig.github.answer(...answers);
      outcomes.push(await rig.readAsync());
    }

    assert.deepEqual(outcomes, Array.from({ length: 4 }, () => new HostStepLog(StepLogOutcome.Missing)));
  });

  it("counts what arrives, whatever length the answer names, takes a log at the limit and lets go of a longer one", async () => {
    const full = new Rig();
    full.github.answer(Rig.to(stored), new Response("a".repeat(limit)));
    const endless = new Rig();
    const body: StoredBody = new StoredBody(200, new Uint8Array(1_024 * 1_024).fill(97));
    endless.github.answer(Rig.to(stored), body.response);

    assert.equal((await full.readAsync())?.text?.length, limit);
    assert.deepEqual([await endless.readAsync(), body.isCancelled], [new HostStepLog(StepLogOutcome.TooLarge), true]);
  });

  it("reads the end of a log whose answer names a length past the limit, from its first whole line, without the token", async () => {
    const rig = new Rig();
    const whole: StoredBody = new StoredBody(200, new Uint8Array(1), { "Content-Length": String(limit + 10) });
    const end = new Response("lf a line\n2026-12-24T16:05:00Z npm test\n##[error]Exit code 1.\n", { status: 206, headers: { "Content-Range": range } });
    rig.github.answer(Rig.to(stored), whole.response, end);

    assert.deepEqual(await rig.readAsync(), new HostStepLog(StepLogOutcome.End, "npm test\nExit code 1.", [2]));
    assert.deepEqual([rig.github.urls(), whole.isCancelled], [[asked, stored, stored], true]);
    assert.deepEqual([rig.github.requests[2]?.init.headers, rig.github.requests[2]?.init.redirect],
      [{ "User-Agent": rig.github.requests[1]?.header("User-Agent"), Range: `bytes=10-${limit + 9}` }, "manual"]);
  });

  it("shows a last line longer than the limit from where the end starts, with or without a line break after it", async () => {
    const texts: (string | null | undefined)[] = [];
    for (const text of ["b".repeat(20), `${"b".repeat(20)}\n`]) {
      const rig = new Rig();
      rig.github.answer(Rig.to(stored), new StoredBody(200, new Uint8Array(1), { "Content-Length": String(limit + 10) }).response,
        new Response(text, { status: 206, headers: { "Content-Range": range } }));
      texts.push((await rig.readAsync())?.text);
    }

    assert.deepEqual(texts, ["b".repeat(20), "b".repeat(20)]);
  });

  it("answers that a log is too large when the storage server gives another part, all of it, a packed one, a refusal or more than was asked for", async () => {
    const chunk: Uint8Array = new Uint8Array(1_024 * 1_024).fill(97);
    const ends: readonly StoredBody[] = [new StoredBody(200, chunk), new StoredBody(206, chunk), new StoredBody(206, chunk, { "Content-Range": `bytes 0-${limit - 1}/${limit + 10}` }),
      new StoredBody(206, chunk, { "Content-Range": range, "Content-Encoding": "gzip" }), new StoredBody(302, chunk, { Location: stored }), new StoredBody(416, chunk),
      new StoredBody(206, chunk, { "Content-Range": range })];
    const answers: unknown[] = [];
    for (const end of ends) {
      const rig = new Rig();
      rig.github.answer(Rig.to(stored), new StoredBody(200, chunk, { "Content-Length": String(limit + 10) }).response, end.response);
      answers.push([(await rig.readAsync())?.outcome, end.isCancelled, rig.github.requests.length]);
    }

    assert.deepEqual(answers, ends.map(() => [StepLogOutcome.TooLarge, true, 3]));
  });

  it("asks for no end when the answer names no length, one that isn't a number or a packed one's, and counts what arrives", async () => {
    const answers: unknown[] = [];
    for (const headers of [{}, { "Content-Length": "much" }, { "Content-Length": String(limit + 10), "Content-Encoding": "gzip" }]) {
      const rig = new Rig();
      rig.github.answer(Rig.to(stored), new Response("x", { headers }));
      answers.push([(await rig.readAsync())?.outcome, rig.github.requests.length]);
    }

    assert.deepEqual(answers, [[StepLogOutcome.Read, 2], [StepLogOutcome.Read, 2], [StepLogOutcome.Read, 2]]);
  });

  it("asks GitHub again each time, keeping neither a log nor its address", async () => {
    const rig = new Rig();
    rig.github.answer(Rig.to(stored), new Response("first"), Rig.to(stored), new Response("second"));

    assert.deepEqual([(await rig.readAsync())?.text, (await rig.readAsync())?.text, rig.github.requests.length], ["first", "second", 4]);
  });

  it("signs out when GitHub refuses the token, but not when the storage server refuses the log, and names no address in a failure", async () => {
    const refused = new Rig();
    refused.github.answer(FakeGitHub.json({}, 401));
    const failures: unknown[] = [(await refused.failAsync() as readonly unknown[])[0]];
    const signedOut: unknown[] = [refused.signIn.refused];
    for (const status of [401, 403, 500]) {
      const rig = new Rig();
      const body: StoredBody = new StoredBody(status, new Uint8Array(1));
      rig.github.answer(Rig.to(stored), body.response);
      failures.push(await rig.failAsync(), body.isCancelled);
      signedOut.push(rig.signIn.refused);
    }

    assert.deepEqual(failures, [FailureCode.Unauthorized, [FailureCode.Unavailable, "GitHub refused the request (401)."], true,
      [FailureCode.Unavailable, "GitHub refused the request (403)."], true, [FailureCode.Unavailable, "GitHub refused the request (500)."], true]);
    assert.deepEqual(signedOut, [["gho_token"], [], [], []]);
  });

  it("fails as Unavailable for an answer of GitHub's that isn't a redirect or names no address, a used-up limit and a refusal", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const answers = [FakeGitHub.json({}), Rig.to(null), FakeGitHub.json({}, 403, { "X-RateLimit-Remaining": "0" }), FakeGitHub.json({}, 500)];
    const failures: unknown[] = [];
    for (const answer of answers) {
      const rig = new Rig();
      rig.github.answer(answer);
      failures.push(await rig.failAsync());
    }

    assert.deepEqual(failures.map(t => (t as readonly unknown[])[0]), answers.map(() => FailureCode.Unavailable));
    assert.deepEqual(failures.map(t => (t as readonly unknown[])[1]).filter((_, t) => t !== 1), ["GitHub's answer couldn't be read.",
      "GitHub's rate limit for this account is used up until 2027-01-15T08:01:00.000Z.", "GitHub refused the request (500)."]);
  });

  it("fails as unreachable, without the log's address, when the storage server can't be reached or doesn't answer in time", async () => {
    const failures: unknown[] = [];
    for (const error of [new TypeError(`fetch failed: ${stored}`), new DOMException(stored, "TimeoutError")]) {
      const rig = new Rig();
      rig.github.answer(Rig.to(stored));
      rig.github.fail(error);
      failures.push(await rig.failAsync());
    }

    assert.deepEqual(failures, [[FailureCode.Unavailable, "GitHub couldn't be reached."], [FailureCode.DeadlineExceeded, "GitHub couldn't be reached."]]);
  });

  it("stops with the caller's reason when the caller gives up while the log is read", async () => {
    const rig = new Rig();
    const caller = new AbortController();
    const reason = new Error("Closed.");
    rig.github.answer(Rig.to(stored));
    rig.github.hold();

    const reading = rig.logs.readAsync(query, caller.signal).then(() => null, (error: unknown) => error);
    await rig.github.askedAsync(2);
    caller.abort(reason);

    assert.equal(await reading, reason);
  });

  it("asks nothing signed out or for another host, and nothing of a GitHub Enterprise server, whose logs are elsewhere", async () => {
    const signedOut = new Rig(null);
    const rig = new Rig();
    rig.signIn.servers.set("ghe.example.com", [new SignedInAccount(3, "monalisa", "ghe_token")]);
    const referenceOf = (host: string, place: string | null): StepLogQuery =>
      new StepLogQuery(new HostActivityReference(host, "octocat", "hello-world", ReferenceKind.Run, "7", undefined, place), "8", 4);

    const answers = [await signedOut.readAsync(), await rig.logs.readAsync(referenceOf("git-gitlab", null), signal),
      await rig.logs.readAsync(referenceOf("git-github", "ghe.example.com"), signal)];

    assert.deepEqual([answers, signedOut.github.requests.length, rig.github.requests.length], [[null, null, new HostStepLog(StepLogOutcome.Elsewhere)], 0, 0]);
  });

  it("answers null when the sign-in ends while the log is read", async () => {
    const rig = new Rig();
    rig.github.answer(Rig.to(stored));
    const release = rig.github.hold();

    const reading = rig.readAsync();
    await rig.github.askedAsync(2);
    rig.signIn.signOut("gho_token");
    release(new Response("x"));

    assert.equal(await reading, null);
  });
});
