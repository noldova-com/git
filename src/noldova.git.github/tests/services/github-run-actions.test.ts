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
import { HostActivityReference, ReferenceKind, RunAction, RunActionAnswer, RunActionOutcome, RunActionRequest } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubRunActions } from "../../src/services/github-run-actions.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const repository = "https://api.github.com/repos/octocat/hello-world";
const reference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7");
const ended = { id: 7, run_attempt: 2, status: "completed" };
const running = { ...ended, status: "in_progress" };
const job = { id: 8, run_id: 7, run_attempt: 2 };
const rerun: RunActionRequest = new RunActionRequest(reference, 2, RunAction.RerunAllJobs);
const rerunJob: RunActionRequest = new RunActionRequest(reference, 2, RunAction.RerunJob, "8");
const cancel: RunActionRequest = new RunActionRequest(reference, 2, RunAction.Cancel);

class Rig {
  private readonly aborter: AbortController = new AbortController();

  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly api: GitHubApi = new GitHubApi(this.github.fetch);
  public readonly actions: GitHubRunActions;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.actions = new GitHubRunActions(this.api, this.signIn);
  }

  public static of(...answers: Response[]): Rig {
    const rig = new Rig();
    rig.github.answer(...answers);
    return rig;
  }

  public get signal(): AbortSignal {
    return this.aborter.signal;
  }

  public get asked(): readonly string[] {
    return this.github.requests.map(t => `${t.init.method ?? "GET"} ${t.url.replace(repository, "")}`);
  }

  public abort(): void {
    this.aborter.abort(new Error("The window closed."));
  }

  public sendAsync(request: RunActionRequest = rerun): Promise<RunActionAnswer | null> {
    return this.actions.sendAsync(request, this.signal);
  }

  public failAsync(request: RunActionRequest = rerun): Promise<unknown> {
    return this.sendAsync(request).then(() => null, (error: unknown) => error instanceof MethodFailureException ? error.failure.code : error);
  }
}

describe("GitHubRunActions", () => {
  it("reads the run just before and sends each action once to its own address, with the token, no body and no redirect followed", async () => {
    const failedJobs = Rig.of(FakeGitHub.json(ended), FakeGitHub.json({}, 201));
    const allJobs = Rig.of(FakeGitHub.json(ended), FakeGitHub.json({}, 201));
    const oneJob = Rig.of(FakeGitHub.json(ended), FakeGitHub.json(job), FakeGitHub.json({}, 201));
    const cancelled = Rig.of(FakeGitHub.json(running), FakeGitHub.json({}, 202));

    const answers = [await failedJobs.sendAsync(new RunActionRequest(reference, 2, RunAction.RerunFailedJobs)), await allJobs.sendAsync(),
      await oneJob.sendAsync(rerunJob), await cancelled.sendAsync(cancel)];

    assert.deepEqual(answers, answers.map(() => new RunActionAnswer(RunActionOutcome.Accepted)));
    assert.deepEqual([failedJobs.asked, allJobs.asked, oneJob.asked, cancelled.asked], [
      ["GET /actions/runs/7", "POST /actions/runs/7/rerun-failed-jobs"], ["GET /actions/runs/7", "POST /actions/runs/7/rerun"],
      ["GET /actions/runs/7", "GET /actions/jobs/8", "POST /actions/jobs/8/rerun"], ["GET /actions/runs/7", "POST /actions/runs/7/cancel"]]);
    const sent = allJobs.github.requests[1];
    assert.deepEqual([sent?.header("Authorization"), sent?.init.redirect, sent?.init.body], ["Bearer gho_token", "manual", undefined]);
  });

  it("sends nothing for a run with another attempt or another state than the person saw, or a job that isn't the run's or its attempt's", async () => {
    const rigs = [Rig.of(FakeGitHub.json({ ...ended, run_attempt: 3 })), Rig.of(FakeGitHub.json(running)), Rig.of(FakeGitHub.json(ended)),
      Rig.of(FakeGitHub.json(ended), FakeGitHub.json({ ...job, run_id: 9 })), Rig.of(FakeGitHub.json(ended), FakeGitHub.json({ ...job, run_attempt: 1 })),
      Rig.of(FakeGitHub.json(ended), FakeGitHub.json({}, 404))];
    const requests = [rerun, rerun, cancel, rerunJob, rerunJob, rerunJob];

    const answers: (RunActionAnswer | null)[] = [];
    for (const [index, rig] of rigs.entries())
      answers.push(await rig.sendAsync(requests[index]));

    assert.deepEqual(answers, answers.map(() => new RunActionAnswer(RunActionOutcome.Changed)));
    assert.deepEqual(rigs.map(t => t.asked.filter(u => u.startsWith("POST")).length), [0, 0, 0, 0, 0, 0]);
  });

  it("asks GitHub for the run also when it has an answer from a moment ago and the account is near its limit", async () => {
    const rig = Rig.of(FakeGitHub.json(ended, 200, { "X-RateLimit-Remaining": "5", "X-RateLimit-Reset": "4102444800" }), FakeGitHub.json({ ...ended, run_attempt: 3 }));
    await rig.api.getAsync("github.com", "/repos/octocat/hello-world/actions/runs/7", "gho_token", rig.signal);

    assert.deepEqual([await rig.sendAsync(), rig.asked], [new RunActionAnswer(RunActionOutcome.Changed), ["GET /actions/runs/7", "GET /actions/runs/7"]]);
  });

  it("answers null and sends nothing when signed out, for another host, for a run GitHub can't show and when the account signs out meanwhile", async () => {
    const signedOut = new Rig(null);
    const other = new Rig();
    const missing = Rig.of(FakeGitHub.json({}, 404));
    const leaving = new Rig();
    const release = leaving.github.hold();

    const answers = [await signedOut.sendAsync(), await other.sendAsync(new RunActionRequest(new HostActivityReference("git-gitlab", "octocat", "hello-world",
      ReferenceKind.Run, "7"), 2, RunAction.Cancel)), await missing.sendAsync()];
    const sending = leaving.sendAsync();
    await leaving.github.askedAsync(1);
    leaving.signIn.signOut("gho_token");
    release(FakeGitHub.json(ended));

    assert.deepEqual([...answers, await sending], [null, null, null, null]);
    assert.deepEqual([signedOut, other, missing, leaving].map(t => t.asked.length), [0, 0, 1, 1]);
  });

  it("answers a refusal with GitHub's reason as one short plain text, and with none where GitHub gives none that helps", async () => {
    const refusals = [FakeGitHub.json({ message: "This workflow is already running" }, 403), FakeGitHub.json({ message: "Cannot cancel a workflow run that is completed." }, 409),
      FakeGitHub.json({ message: ` a\u001b[31m\u202eb\n${"c".repeat(400)}` }, 422), FakeGitHub.json({ message: "Not Found" }, 404), FakeGitHub.json({ message: " \n" }, 403),
      FakeGitHub.json({ error: "x" }, 403), new Response("<html>", { status: 403 }), new Response("x".repeat(65_537), { status: 403 }), new Response(null, { status: 400 })];

    const reasons: (string | null | undefined)[] = [];
    const outcomes: (string | undefined)[] = [];
    for (const refusal of refusals) {
      const rig = Rig.of(FakeGitHub.json(ended), refusal);
      const answer = await rig.sendAsync();
      outcomes.push(`${answer?.outcome} ${rig.asked.length}`);
      reasons.push(answer?.reason);
    }

    assert.deepEqual(outcomes, refusals.map(() => "Refused 2"));
    assert.deepEqual(reasons, ["This workflow is already running", "Cannot cancel a workflow run that is completed.", `a [31m b ${"c".repeat(291)}`,
      null, null, null, null, null, null]);
  });

  it("never sends again after a lost answer, a time limit or a server error, and answers that it doesn't know", async () => {
    const lost = Rig.of(FakeGitHub.json(ended));
    lost.github.fail(new TypeError("fetch failed"));
    const late = Rig.of(FakeGitHub.json(ended));
    late.github.fail(new DOMException("The operation timed out.", "TimeoutError"));
    const broken = Rig.of(FakeGitHub.json(ended), FakeGitHub.json({ message: "Server Error" }, 502));
    const rigs = [lost, late, broken];

    const answers: (RunActionAnswer | null)[] = [];
    for (const rig of rigs)
      answers.push(await rig.sendAsync());

    assert.deepEqual(answers, answers.map(() => new RunActionAnswer(RunActionOutcome.Unanswered)));
    assert.deepEqual(rigs.map(t => t.asked.length), [2, 2, 2]);
  });

  it("fails without sending when the run can't be read, and fails a request GitHub's limit or a moved repository stops", async () => {
    const unread = new Rig();
    unread.github.fail(new TypeError("fetch failed"));
    const limited = Rig.of(FakeGitHub.json(ended), FakeGitHub.json({ message: "Slow down" }, 403, { "Retry-After": "60" }));
    const moved = Rig.of(FakeGitHub.json(ended), new Response(null, { status: 307, headers: { Location: "https://api.github.com/repositories/1/actions/runs/7/rerun" } }));

    assert.deepEqual([await unread.failAsync(), await limited.failAsync(), await moved.failAsync()], [FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable]);
    assert.deepEqual([unread, limited, moved].map(t => t.asked.length), [1, 2, 2]);
  });

  it("signs the account out when GitHub refuses its token, before or at the request", async () => {
    const before = Rig.of(FakeGitHub.json({}, 401));
    const at = Rig.of(FakeGitHub.json(ended), FakeGitHub.json({}, 401));

    assert.deepEqual([await before.failAsync(), await at.failAsync()], [FailureCode.Unauthorized, FailureCode.Unauthorized]);
    assert.deepEqual([before.signIn.refused, at.signIn.refused], [["gho_token"], ["gho_token"]]);
  });

  it("stops when the window closes, before the request and while GitHub's reason arrives", async () => {
    const early = new Rig();
    early.github.hold();
    const reading = early.failAsync();
    await early.github.askedAsync(1);
    early.abort();
    const late = new Rig();
    const body = new ReadableStream<Uint8Array>({
      pull: controller => {
        late.abort();
        controller.error(new TypeError("terminated"));
      }
    }, { highWaterMark: 0 });
    late.github.answer(FakeGitHub.json(ended), new Response(body, { status: 403 }));

    assert.deepEqual([String(await reading), String(await late.failAsync())], ["Error: The window closed.", "Error: The window closed."]);
    assert.deepEqual([early.asked.length, late.asked.length], [1, 2]);
  });

  it("has the repository's checks read again after the request, also when its answer was lost, and not when nothing was sent", async () => {
    const counts: number[] = [];
    for (const last of [FakeGitHub.json({}, 201), null]) {
      const rig = Rig.of(FakeGitHub.json({ sha: "a" }), FakeGitHub.json(ended));
      await rig.api.getAsync("github.com", "/repos/octocat/hello-world/commits/a", "gho_token", rig.signal);
      if (Object.isNull(last))
        rig.github.fail(new TypeError("fetch failed"));
      else
        rig.github.answer(last);
      rig.github.answer(FakeGitHub.json({ sha: "a" }));
      await rig.sendAsync();
      await rig.api.getAsync("github.com", "/repos/octocat/hello-world/commits/a", "gho_token", rig.signal);
      counts.push(rig.asked.filter(t => t === "GET /commits/a").length);
    }
    const unsent = Rig.of(FakeGitHub.json({ sha: "a" }), FakeGitHub.json(running));
    await unsent.api.getAsync("github.com", "/repos/octocat/hello-world/commits/a", "gho_token", unsent.signal);
    await unsent.sendAsync();
    await unsent.api.getAsync("github.com", "/repos/octocat/hello-world/commits/a", "gho_token", unsent.signal);

    assert.deepEqual([counts, unsent.asked], [[2, 2], ["GET /commits/a", "GET /actions/runs/7"]]);
  });
});
