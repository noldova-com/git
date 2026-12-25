/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { type JsonObject, JsonReader } from "@noldova/context.json";
import { CheckState, HostActivityReference, HostRun, type HostRunDetail, HostRunStep, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubRepository } from "../../src/models/github-repository.ts";
import { RunAnswer } from "../../src/models/run-answer.ts";

const started = "2026-11-01T10:00:00Z";
const ended = "2026-11-01T10:05:00Z";
const read: JsonObject = { display_title: "Greet by name", run_number: 128, run_attempt: 2, event: "pull_request", conclusion: "failure",
  pull_requests: [{ number: 42, url: "https://api.github.com/repos/octocat/hello-world/pulls/42" }] };
const job: JsonObject = { id: 8, name: "Windows x64", status: "completed", conclusion: "failure", html_url: "https://github.com/octocat/hello-world/actions/runs/7/job/8",
  started_at: started, completed_at: ended, steps: [] };
const step: JsonObject = { number: 4, name: "Test", status: "completed", conclusion: "failure", started_at: started, completed_at: ended };

class Answers {
  public static runOf(state: CheckState): HostRun {
    const isEnded: boolean = state !== CheckState.Queued && state !== CheckState.Running;
    return new HostRun(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7"), "CI", state,
      "https://github.com/octocat/hello-world/actions/runs/7", null, "main", null, 1_000, isEnded ? 2_000 : null, 0, 0);
  }

  public static detailOf(run: JsonObject, jobs: readonly JsonObject[] = [], state: CheckState = CheckState.Failed, host: string = "github.com"): HostRunDetail {
    const repository: GitHubRepository | null = GitHubRepository.parse(host, "octocat/hello-world");
    assert.ok(repository);
    return RunAnswer.detailOf(Answers.runOf(state), JsonReader.fromValue(run), jobs.map(t => JsonReader.fromValue(t)), repository, false);
  }

  public static stepsOf(jobParts: JsonObject, ...steps: readonly JsonObject[]): readonly HostRunStep[] {
    return Answers.detailOf(read, [{ ...job, ...jobParts, steps: steps.map(t => ({ ...step, ...t })) }]).jobs[0]?.steps ?? [];
  }
}

describe("RunAnswer", () => {
  it("lets a run be changed only by an account that may push to a repository that isn't archived", () => {
    const repositories: readonly JsonObject[] = [{ permissions: { push: true }, archived: false }, { permissions: { push: false }, archived: false },
      { permissions: { push: true }, archived: true }, { archived: false }];

    assert.deepEqual(repositories.map(t => RunAnswer.isChangeable(JsonReader.fromValue(t))), [true, false, false, false]);
  });

  it("takes a run for ended only once GitHub calls it completed, ignoring case", () => {
    assert.deepEqual(["completed", "COMPLETED", "in_progress", "queued", "waiting", "requested"].map(t => RunAnswer.isEnded(JsonReader.fromValue({ status: t }))),
      [true, true, false, false, false, false]);
  });

  it("reads a run's title, number, attempt, what started it, its pull request, and its jobs with their steps", () => {
    const detail: HostRunDetail = Answers.detailOf(read, [{ ...job, steps: [step] }]);

    assert.deepEqual([detail.title, detail.number, detail.attempt, detail.event, detail.isCancelled, detail.pullRequest?.number, detail.pullRequest?.place],
      ["Greet by name", 128, 2, "pull_request", false, 42, null]);
    assert.deepEqual(detail.jobs.map(t => t.toJson()), [{ id: "8", name: "Windows x64", state: "Failed", isCancelled: false, url: job["html_url"],
      startedAt: Date.parse(started), finishedAt: Date.parse(ended),
      steps: [new HostRunStep(4, "Test", CheckState.Failed, false, Date.parse(started), Date.parse(ended)).toJson()] }]);
  });

  it("names the pull request only when GitHub gives exactly one of the run's own repository, on its own server, ignoring case", () => {
    const own = { number: 42, url: "https://api.github.com/repos/Octocat/Hello-World/pulls/42" };
    const upstream = { number: 9, url: "https://api.github.com/repos/upstream/hello-world/pulls/9" };
    const enterprise = { number: 5, url: "https://ghe.example.com/api/v3/repos/octocat/hello-world/pulls/5" };
    const lists = [null, [], [own], [upstream], [upstream, own], [own, { number: 43, url: "https://api.github.com/repos/octocat/hello-world/pulls/43" }], [enterprise]];

    assert.deepEqual(lists.map(t => Answers.detailOf({ ...read, pull_requests: t }).pullRequest?.number ?? null), [null, null, 42, null, 42, null, null]);
    const there = Answers.detailOf({ ...read, pull_requests: [own, enterprise] }, [], CheckState.Failed, "ghe.example.com").pullRequest;
    assert.deepEqual([there?.number, there?.place], [5, "ghe.example.com"]);
  });

  it("falls back to the workflow's name, the job's id and the step's number for a blank title or name", () => {
    const detail: HostRunDetail = Answers.detailOf({ ...read, display_title: " " }, [{ ...job, name: "", steps: [{ ...step, name: "  " }] }]);

    assert.deepEqual([detail.title, detail.jobs[0]?.name, detail.jobs[0]?.steps[0]?.name], ["CI", "8", "Step 4"]);
  });

  it("says a run or a job was cancelled only when GitHub concludes so, not when it was skipped or goes on", () => {
    const conclusions = ["cancelled", "CANCELLED", "skipped", "neutral", "success"];

    assert.deepEqual(conclusions.map(t => Answers.detailOf({ ...read, conclusion: t }, [], t === "success" ? CheckState.Succeeded : CheckState.Neutral).isCancelled),
      [true, true, false, false, false]);
    assert.equal(Answers.detailOf({ ...read, conclusion: null }, [], CheckState.Running).isCancelled, false);
    const jobs = Answers.detailOf(read, [...conclusions.map(t => ({ ...job, conclusion: t })), { ...job, status: "in_progress", conclusion: null, completed_at: null }]).jobs;
    assert.deepEqual(jobs.map(t => [t.state, t.isCancelled]), [["Neutral", true], ["Neutral", true], ["Neutral", false], ["Neutral", false], ["Succeeded", false],
      ["Running", false]]);
  });

  it("gives a waiting job no times, a running one no end, and a skipped one that GitHub ends before its start the start as its end", () => {
    const jobs = Answers.detailOf(read, [{ ...job, status: "queued", conclusion: null, completed_at: null },
      { ...job, status: "in_progress", conclusion: null, completed_at: null }, { ...job, conclusion: "skipped", started_at: ended, completed_at: started },
      { ...job, started_at: null }, { ...job, completed_at: null }]).jobs;

    assert.deepEqual(jobs.map(t => [t.startedAt, t.finishedAt]), [[null, null], [Date.parse(started), null], [Date.parse(ended), Date.parse(ended)],
      [null, Date.parse(ended)], [Date.parse(started), null]]);
  });

  it("reads a step that hasn't started as queued and one that runs as running while their job goes on", () => {
    const steps = Answers.stepsOf({ status: "in_progress", conclusion: null, completed_at: null }, {},
      { status: "in_progress", conclusion: null, completed_at: null }, { status: "pending", conclusion: null, started_at: null, completed_at: null });

    assert.deepEqual(steps.map(t => [t.state, t.isCancelled, t.startedAt, t.finishedAt]), [["Failed", false, Date.parse(started), Date.parse(ended)],
      ["Running", false, Date.parse(started), null], ["Queued", false, null, null]]);
  });

  it("leaves no step running or waiting in a job that has ended: the one it ran counts as cancelled, the ones after it as skipped", () => {
    const steps = Answers.stepsOf({ conclusion: "cancelled" }, { status: "in_progress", conclusion: null, completed_at: null },
      { status: "pending", conclusion: null, started_at: null, completed_at: null }, { conclusion: "cancelled" }, { conclusion: "skipped" });

    assert.deepEqual(steps.map(t => [t.state, t.isCancelled, t.startedAt, t.finishedAt]), [["Neutral", true, Date.parse(started), null], ["Neutral", false, null, null],
      ["Neutral", true, Date.parse(started), Date.parse(ended)], ["Neutral", false, Date.parse(started), Date.parse(ended)]]);
  });
});
