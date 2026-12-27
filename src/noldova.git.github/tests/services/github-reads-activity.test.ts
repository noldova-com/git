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
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { CheckState, HostActivityReference, HostCommit, HostPerson, HostRun, type HostRunDetail, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubReads } from "../../src/services/github-reads.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const user = { login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/583231", html_url: "https://github.com/octocat" };
const started = "2026-11-01T10:00:00Z";
const updated = "2026-11-01T10:18:40Z";
const png: Uint8Array<ArrayBuffer> = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const avatar = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
const runUrl = "https://github.com/octocat/hello-world/actions/runs/30433642";
const run = { name: "CI · macOS x64", status: "completed", conclusion: "failure", html_url: runUrl, actor: user, head_branch: "main", head_sha: sha,
  run_started_at: started, updated_at: updated };
const commit = { sha, html_url: `https://github.com/octocat/hello-world/commit/${sha}`, author: user, stats: { additions: 3, deletions: 2 }, files: [{}, {}],
  commit: { message: "Check the key helper\n\nThe helper read the wrong key.", author: { name: "The Octocat", date: started } } };
const runReference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "30433642");
const commitReference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, "6dcb09b");
const octocat: HostPerson = new HostPerson("octocat", avatar, "https://github.com/octocat");

function jobs(...states: readonly (readonly [string, string | null])[]): Response {
  return FakeGitHub.json({ total_count: states.length, jobs: states.map(([status, conclusion]) => ({ status, conclusion })) });
}

const writable = { permissions: { push: true }, archived: false };
const detailed = { ...run, display_title: "Greet by name", run_number: 128, run_attempt: 1, event: "push", pull_requests: [] };

function jobOf(id: number, conclusion: string | null): object {
  const parts = { status: conclusion === null ? "in_progress" : "completed", conclusion, started_at: started, completed_at: conclusion === null ? null : updated };
  return { ...parts, id, name: `Job ${id}`, html_url: `${runUrl}/job/${id}`, steps: [{ ...parts, number: 1, name: "Test" }] };
}

function image(): Response {
  return new Response(new Blob([png]), { status: 200, headers: { "Content-Type": "image/png" } });
}

function codeOf(error: unknown): string | null {
  return error instanceof MethodFailureException ? error.failure.code : null;
}

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly reads: GitHubReads;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.reads = new GitHubReads(new GitHubApi(this.github.fetch), this.signIn, new GitHubAvatars(this.github.fetch, new FakeModuleLog()), new FakeModuleLog());
  }
}

describe("GitHubReads, runs and commits", () => {
  it("reads a run with its starter's avatar, and counts its failed and passed jobs, leaving out the jobs still running or skipped", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json(run), jobs(["completed", "failure"], ["completed", "timed_out"], ["completed", "success"], ["completed", "skipped"],
      ["in_progress", null], ["queued", null]), image());

    const read: HostRun | null = await rig.reads.readRunAsync(runReference, signal);

    assert.deepEqual(read, new HostRun(runReference, "CI · macOS x64", CheckState.Failed, runUrl, octocat, "main", sha, Date.parse(started),
      Date.parse(updated), 2, 1));
    assert.deepEqual(rig.github.urls(), ["https://api.github.com/repos/octocat/hello-world/actions/runs/30433642",
      "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/jobs?per_page=100", "https://avatars.githubusercontent.com/u/583231?s=64"]);
  });

  it("reads every page of a run's jobs up to their total, counting the jobs past the first hundred", async () => {
    const rig = new Rig();
    const failed = Array.from({ length: 100 }, () => ({ status: "completed", conclusion: "failure" }));
    const passed = Array.from({ length: 50 }, () => ({ status: "completed", conclusion: "success" }));
    rig.github.answer(FakeGitHub.json({ ...run, actor: null }), FakeGitHub.json({ total_count: 150, jobs: failed }),
      FakeGitHub.json({ total_count: 150, jobs: passed }));

    const read: HostRun | null = await rig.reads.readRunAsync(runReference, signal);

    assert.deepEqual([read?.failed, read?.passed, rig.github.urls().slice(1)], [100, 50, [
      "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/jobs?per_page=100",
      "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/jobs?per_page=100&page=2"]]);
  });

  it("reads a run in each state, finished only once it completes and not before it started, without a starter or branch GitHub doesn't name", async () => {
    const rig = new Rig();
    const states = [["queued", null], ["waiting", null], ["in_progress", null], ["completed", "success"], ["completed", "cancelled"], ["completed", "failure"]];
    for (const [status, conclusion] of states)
      rig.github.answer(FakeGitHub.json({ ...run, status, conclusion, actor: null, head_branch: null, updated_at: "2026-11-01T09:00:00Z" }), jobs());

    const reads: (HostRun | null)[] = [];
    for (let index = 0; index < states.length; index++)
      reads.push(await rig.reads.readRunAsync(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, `${index + 1}`), signal));

    assert.deepEqual(reads.map(t => [t?.state, t?.finishedAt, t?.author, t?.branch]), [[CheckState.Queued, null, null, null],
      [CheckState.Queued, null, null, null], [CheckState.Running, null, null, null], [CheckState.Succeeded, Date.parse(started), null, null],
      [CheckState.Neutral, Date.parse(started), null, null], [CheckState.Failed, Date.parse(started), null, null]]);
  });

  it("reads a run with its jobs and their steps, past the first hundred jobs too", async () => {
    const rig = new Rig();
    const first = Array.from({ length: 100 }, (_, t) => jobOf(t + 1, "success"));
    rig.github.answer(FakeGitHub.json(detailed), FakeGitHub.json({ total_count: 101, jobs: first }), FakeGitHub.json(writable),
      FakeGitHub.json({ total_count: 101, jobs: [jobOf(101, "failure")] }), image());

    const read: HostRunDetail | null = await rig.reads.readRunDetailAsync(runReference, signal);

    assert.deepEqual([read?.run.author, read?.run.failed, read?.run.passed, read?.title, read?.jobs.length, read?.jobs[100]?.id, read?.jobs[100]?.steps.map(t => t.name),
      read?.isChangeable], [octocat, 1, 100, "Greet by name", 101, "101", ["Test"], true]);
    assert.deepEqual(rig.github.urls().slice(0, 4), ["https://api.github.com/repos/octocat/hello-world/actions/runs/30433642",
      "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/jobs?per_page=100", "https://api.github.com/repos/octocat/hello-world",
      "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/jobs?per_page=100&page=2"]);
  });

  it("says that a run can't be changed when the account may only read its repository, or GitHub doesn't show the repository", async () => {
    const changeable: (boolean | undefined)[] = [];
    for (const answer of [FakeGitHub.json({ ...writable, permissions: { push: false } }), FakeGitHub.json({}, 404)]) {
      const rig = new Rig();
      rig.github.answer(FakeGitHub.json({ ...detailed, actor: null }), FakeGitHub.json({ total_count: 0, jobs: [] }), answer);
      changeable.push((await rig.reads.readRunDetailAsync(runReference, signal))?.isChangeable);
    }

    assert.deepEqual(changeable, [false, false]);
  });

  it("asks GitHub again for a run's jobs each time, naming the answers it has, while a link's read keeps its answer for a minute", async () => {
    const rig = new Rig();
    const running = { ...detailed, actor: null, status: "in_progress", conclusion: null };
    rig.github.answer(FakeGitHub.json(running, 200, { ETag: "\"run\"" }), FakeGitHub.json({ total_count: 1, jobs: [jobOf(1, null)] }, 200, { ETag: "\"jobs\"" }),
      FakeGitHub.json(writable), new Response(null, { status: 304 }), FakeGitHub.json({ total_count: 1, jobs: [jobOf(1, "success")] }));

    const states: (string | undefined)[] = [];
    for (let index = 0; index < 2; index++)
      states.push((await rig.reads.readRunDetailAsync(runReference, signal))?.jobs[0]?.state);
    const link: HostRun | null = await rig.reads.readRunAsync(runReference, signal);

    assert.deepEqual([states, link?.passed], [[CheckState.Running, CheckState.Succeeded], 1]);
    assert.deepEqual(rig.github.requests.map(t => t.header("If-None-Match")), [null, null, null, "\"run\"", "\"jobs\""]);
  });

  it("reads a commit with its message's first line, its author's account and avatar, and its counts", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json(commit), image());

    const read: HostCommit | null = await rig.reads.readCommitAsync(commitReference, signal);

    assert.deepEqual(read, new HostCommit(commitReference, sha, "Check the key helper", commit.html_url, octocat, Date.parse(started), 3, 2, 2));
    assert.deepEqual(rig.github.urls(), ["https://api.github.com/repos/octocat/hello-world/commits/6dcb09b",
      "https://avatars.githubusercontent.com/u/583231?s=64"]);
  });

  it("leaves a commit's file count out when GitHub's list of its files is full, since more may follow", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ ...commit, author: null, files: Array.from({ length: 300 }, () => ({})) }),
      FakeGitHub.json({ ...commit, author: null, files: Array.from({ length: 299 }, () => ({})) }));

    const full: HostCommit | null = await rig.reads.readCommitAsync(commitReference, signal);
    const short: HostCommit | null = await rig.reads.readCommitAsync(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit,
      "1111111"), signal);

    assert.deepEqual([full?.changedFiles, short?.changedFiles], [null, 299]);
  });

  it("reads a commit whose author GitHub knows no account for by the name its commit carries, with no avatar", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ ...commit, author: null, commit: { ...commit.commit, message: "One line" } }));

    const read: HostCommit | null = await rig.reads.readCommitAsync(commitReference, signal);

    assert.deepEqual([read?.title, read?.author], ["One line", new HostPerson("The Octocat", null, null)]);
    assert.equal(rig.github.requests.length, 1);
  });

  it("answers null without asking GitHub when signed out or for another host, and null for a run, its jobs or a commit GitHub can't show", async () => {
    const signedOut = new Rig(null);
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({}, 404), jobs(), FakeGitHub.json({ ...run, actor: null }), FakeGitHub.json({}, 404), FakeGitHub.json({}, 404));
    const other = new HostActivityReference("git-gitlab", "octocat", "hello-world", ReferenceKind.Run, "1");

    const answers = [await signedOut.reads.readRunAsync(runReference, signal), await signedOut.reads.readCommitAsync(commitReference, signal),
      await rig.reads.readRunAsync(other, signal), await rig.reads.readCommitAsync(new HostActivityReference("git-gitlab", "octocat", "hello-world",
        ReferenceKind.Commit, sha), signal), await rig.reads.readRunAsync(runReference, signal),
      await rig.reads.readRunAsync(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "2"), signal),
      await rig.reads.readCommitAsync(commitReference, signal)];

    assert.deepEqual([answers, signedOut.github.requests.length, rig.github.requests.length], [[null, null, null, null, null, null, null], 0, 5]);
  });

  it("answers null for a run's detail when signed out, for another host and for a run GitHub can't show, and fails one it can't read as Unavailable", async () => {
    const signedOut = new Rig(null);
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({}, 404), jobs(), FakeGitHub.json(writable), FakeGitHub.json({ ...detailed, actor: null, run_number: null }), jobs());

    const answers = [await signedOut.reads.readRunDetailAsync(runReference, signal),
      await rig.reads.readRunDetailAsync(new HostActivityReference("git-gitlab", "octocat", "hello-world", ReferenceKind.Run, "1"), signal),
      await rig.reads.readRunDetailAsync(runReference, signal)];
    const failure: string | null = await rig.reads.readRunDetailAsync(runReference, signal).then(() => null, codeOf);

    assert.deepEqual([answers, failure, signedOut.github.requests.length, rig.github.requests.length], [[null, null, null], FailureCode.Unavailable, 0, 5]);
  });

  it("answers null for a run or a commit read while the sign-in ends", async () => {
    const rig = new Rig();
    const release = rig.github.hold();
    rig.github.answer(jobs());
    const releaseCommit = rig.github.hold();

    const reading: Promise<HostRun | null> = rig.reads.readRunAsync(runReference, signal);
    await rig.github.askedAsync(2);
    const readingCommit: Promise<HostCommit | null> = rig.reads.readCommitAsync(commitReference, signal);
    await rig.github.askedAsync(3);
    rig.signIn.signOut("gho_token");
    release(FakeGitHub.json({ ...run, actor: null }));
    releaseCommit(FakeGitHub.json({ ...commit, author: null }));

    assert.deepEqual([await reading, await readingCommit], [null, null]);
  });

  it("tells the sign-in when GitHub refuses its token, and fails a run or a commit it can't read as Unavailable", async () => {
    const rig = new Rig();
    const refused = (): Response => FakeGitHub.json({ message: "Bad credentials" }, 401);
    rig.github.answer(refused(), jobs(), FakeGitHub.json({ ...run, actor: null, name: "" }), jobs(), FakeGitHub.json({ ...run, actor: null }),
      FakeGitHub.json({ jobs: null }), refused(), FakeGitHub.json({ ...commit, author: null, stats: null }),
      FakeGitHub.json({ ...commit, author: null, commit: { ...commit.commit, message: "\nBody only." } }));
    const runs: HostActivityReference[] = ["1", "2", "3"].map(t => new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, t));
    const commits: HostActivityReference[] = ["1111111", "2222222", "3333333"]
      .map(t => new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, t));

    const failures: (string | null)[] = [];
    for (const reference of runs)
      failures.push(await rig.reads.readRunAsync(reference, signal).then(() => null, codeOf));
    for (const reference of commits)
      failures.push(await rig.reads.readCommitAsync(reference, signal).then(() => null, codeOf));

    assert.deepEqual([failures, rig.signIn.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unauthorized,
      FailureCode.Unavailable, FailureCode.Unavailable], ["gho_token", "gho_token"]]);
  });
});
