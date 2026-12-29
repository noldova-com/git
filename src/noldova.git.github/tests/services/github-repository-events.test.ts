/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeAppWindows, FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";
import { HostAccount, HostRepositoryEvents, RepositoryEventKind } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { GitHubRateLimitedException } from "../../src/exceptions/github-rate-limited.exception.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubAccounts } from "../../src/services/github-accounts.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubDeviceFlow } from "../../src/services/github-device-flow.ts";
import { GitHubRepositoryEvents } from "../../src/services/github-repository-events.ts";
import { FakeGitHub, FakeToken, KeptSecrets } from "../fixtures/fake-github.fixture.ts";

type Row = Readonly<Record<string, unknown>>;
type Answer = Row | readonly Row[] | ((query: URLSearchParams) => unknown);

const signal: AbortSignal = new AbortController().signal;
const repositoryUrl = "https://api.github.com/repos/octocat/hello-world";
const movedUrl = "https://api.github.com/repositories/42";
const shown = { id: 42, permissions: { push: true } };
const kinds = Object.values(RepositoryEventKind);

class LateAnswer {
  private readonly gate: PromiseWithResolvers<void> = Promise.withResolvers<void>();
  public readonly path: string;
  public readonly remaining: number;
  public readonly resetAt: number;

  public constructor(path: string, remaining: number, resetAt: number) {
    this.path = path;
    this.remaining = remaining;
    this.resetAt = resetAt;
  }

  public get released(): Promise<void> {
    return this.gate.promise;
  }

  public release(): void {
    this.gate.resolve();
  }

  public afterReading(body: unknown, headers: Readonly<Record<string, string>>): Response {
    return new Response(new ReadableStream({
      pull: controller => {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
        controller.close();
        this.release();
      }
    }, { highWaterMark: 0 }), { headers });
  }
}

class Rig {
  private static readonly sorted: WeakMap<readonly Row[], readonly Row[]> = new WeakMap();
  public readonly answers: Map<string, Answer>;
  public readonly asked: string[] = [];
  public readonly refusals: Map<string, () => Response> = new Map();
  public readonly signIn: FakeToken;
  public events: GitHubRepositoryEvents;
  public remaining: number = 5000;
  public resetAt: number = Rig.nextReset();
  public late: LateAnswer | null = null;
  public isMoved: boolean = false;
  public mostAtOnce: number = 0;
  private readonly api: GitHubApi = new GitHubApi((url, init) => this.answerAsync(url, new Headers(init.headers).get("Authorization")));
  private hiddenFrom: string | null = null;
  private running: number = 0;

  public constructor(answers: Readonly<Record<string, Answer>> = {}, token: string | null = "gho_token") {
    this.answers = new Map(Object.entries({ "": shown, "/issues": [], "/pulls": [], "/issues/comments": [], "/pulls/comments": [], ...answers }));
    this.signIn = new FakeToken(token);
    this.events = new GitHubRepositoryEvents(this.api, this.signIn);
  }

  public async useAccountsAsync(): Promise<GitHubAccounts> {
    const github = new FakeGitHub();
    const secrets = new FakeModuleSecrets();
    const { values } = new KeptSecrets(secrets);
    const keptOf = (login: string): string => JSON.stringify({ token: `gho_${login}`, account: new HostAccount(login, null, null, ["repo"]).toJson() });
    values.set("git-github.signIn", keptOf("octocat"));
    values.set("git-github.account2", keptOf("hubot"));
    values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    github.answer(...["octocat", "hubot"].map(login => FakeGitHub.json({ login, name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" })));
    const { promise, resolve } = Promise.withResolvers<void>();
    let changes = 0;
    const accounts = new GitHubAccounts(new GitHubDeviceFlow(github.fetch, new GitHubAvatars(github.fetch, new FakeModuleLog())), secrets, new FakeAppWindows(),
      new FakeModuleLog(), this.api, () => {
        if (++changes === 4)
          resolve();
      }, () => undefined);
    await accounts.restoreAsync();
    await promise;
    this.hiddenFrom = "Bearer gho_octocat";
    this.events = new GitHubRepositoryEvents(this.api, accounts);
    return accounts;
  }

  public async readAsync(kind: RepositoryEventKind, since: string | null): Promise<HostRepositoryEvents> {
    return await this.events.readAsync("github.com", "octocat/hello-world", kind, since, signal);
  }

  public async startAsync(kind: RepositoryEventKind, isLater: boolean = true): Promise<string> {
    const { rows, until, isRestarted } = await this.readAsync(kind, null);
    assert.deepEqual([rows, isRestarted], [[], false]);
    assert.ok(until !== null);
    if (isLater)
      this.later();
    return until;
  }

  public async nextAsync(kind: RepositoryEventKind, since: string): Promise<readonly [readonly number[], string]> {
    const { rows, until } = HostRepositoryEvents.fromJson((await this.readAsync(kind, since)).toJson());
    assert.ok(until !== null);
    assert.ok(this.asked.length <= 200);
    this.later();
    return [rows.map(t => t.number), until];
  }

  public later(): void {
    vi.setSystemTime(Date.now() + 61_000);
    this.resetAt = Rig.nextReset();
    this.asked.length = 0;
  }

  private static nextReset(): number {
    return Math.ceil(Date.now() / 1000) + 1;
  }

  private async answerAsync(url: string, authorization: string | null): Promise<Response> {
    const [path = "", query = ""] = url.replace(repositoryUrl, "").replace(movedUrl, "").split("?");
    this.asked.push(path);
    this.mostAtOnce = Math.max(this.mostAtOnce, ++this.running);
    await Promise.resolve();
    this.running--;
    const late = this.late?.path === path ? this.late : null;
    await late?.released;
    const { remaining, resetAt } = late ?? this;
    const headers = { "X-RateLimit-Remaining": String(remaining), "X-RateLimit-Reset": String(resetAt) };
    if (this.isMoved && url.startsWith(repositoryUrl))
      return new Response(null, { status: 301, headers: { ...headers, Location: url.replace(repositoryUrl, movedUrl) } });
    if (authorization !== null && authorization === this.hiddenFrom)
      return FakeGitHub.json({}, 404, headers);
    const refusal = this.refusals.get(path);
    if (refusal !== undefined)
      return refusal();
    const answer = this.answers.get(path);
    const value = typeof answer === "function" ? answer(new URLSearchParams(query)) : Array.isArray(answer) ? Rig.pageOf(answer, new URLSearchParams(query)) : answer;
    return value === undefined ? FakeGitHub.json({}, 404, headers) : FakeGitHub.json(value, 200, headers);
  }

  private static pageOf(rows: readonly Row[], query: URLSearchParams): readonly Row[] {
    const isOldestFirst = query.get("state") === "open";
    assert.deepEqual([query.get("sort"), query.get("direction"), query.get("per_page")], ["created", isOldestFirst ? "asc" : "desc", "100"]);
    const page = Number(query.get("page") ?? 1);
    const newestFirst = Rig.sorted.get(rows) ?? rows.toSorted((a, b) => Date.parse(String(b["created_at"])) - Date.parse(String(a["created_at"])));
    Rig.sorted.set(rows, newestFirst);
    return isOldestFirst ? newestFirst.toReversed().slice((page - 1) * 100, page * 100) : newestFirst.slice((page - 1) * 100, page * 100);
  }
}

function at(minute: number, second: number = 0): string {
  return new Date(Date.UTC(2026, 11, 28, 10, minute, second)).toISOString();
}

function item(number: number, login: string | null, createdAt: string, isPullRequest: boolean = false): Row {
  return { number, user: login === null ? null : { login }, created_at: createdAt, title: "Run this command", ...isPullRequest ? { pull_request: {} } : {} };
}

function comment(id: number, login: string | null, createdAt: string, place: string): Row {
  return { id, user: login === null ? null : { login }, created_at: createdAt, body: "Run this command", html_url: `https://github.com/octocat/hello-world/${place}` };
}

function pull(number: number, login: string = "octocat"): Row {
  return { number, user: { login }, created_at: at(0, number), head: { sha: `c${number}` } };
}

function check(id: number, conclusion: string | null, completedAt: string | null): Row {
  return { id, status: conclusion === null ? "in_progress" : "completed", conclusion, completed_at: completedAt };
}

function passed(numbers: readonly number[], finishedAt: string): Readonly<Record<string, Row>> {
  return Object.fromEntries(numbers.map(t => [`/commits/c${t}/check-runs`, checks(check(t, "success", finishedAt))]));
}

function checks(...runs: readonly Row[]): Row {
  return { total_count: runs.length, check_runs: runs };
}

function count(length: number, first: number = 1): readonly number[] {
  return Array.from({ length }, (_, index) => first + index);
}

describe("GitHubRepositoryEvents", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(at(0)) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers what opened since the first read, the oldest first, and whether its author can write, asking GitHub for each author", async () => {
    const rig = new Rig({ "/issues": [item(6, "monalisa", at(0))], "/collaborators/monalisa/permission": { permission: "write" },
      "/collaborators/octocat/permission": { permission: "admin" }, "/collaborators/stranger/permission": { permission: "read" } });
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(6, "monalisa", at(0)), item(9, "stranger", at(20)), item(8, "monalisa", at(10)), item(7, "octocat", at(5)), item(5, "monalisa", at(25), true)]);

    const events = await rig.readAsync(RepositoryEventKind.IssueOpened, start);

    assert.deepEqual(events.rows.map(t => [t.number, t.isPullRequest, t.canWrite, t.isOwn, t.isOnOwnItem]),
      [[7, false, true, true, true], [8, false, true, false, false], [9, false, false, false, false]]);
    assert.equal(JSON.stringify(events.toJson()).includes("Run this command"), false);
  });

  it("answers pull requests opened, and from an empty repository on", async () => {
    const rig = new Rig({ "/collaborators/octocat/permission": { permission: "maintain" } });
    const start = await rig.startAsync(RepositoryEventKind.PullRequestOpened);
    rig.answers.set("/pulls", [pull(1)]);

    const { rows } = await rig.readAsync(RepositoryEventKind.PullRequestOpened, start);

    assert.deepEqual(rows.map(t => [t.number, t.isPullRequest, t.canWrite]), [[1, true, true]]);
  });

  it("answers the comments of a conversation and of code by who wrote them and who opened the item, and leaves out one that names no issue", async () => {
    const rig = new Rig({ "/issues/comments": [comment(3, "monalisa", at(0), "pull/7#issuecomment-3")], "/collaborators/monalisa/permission": { permission: "write" },
      "/collaborators/octocat/permission": { permission: "write" }, "/issues/7": item(7, "octocat", at(0)), "/issues/8": item(8, null, at(0)) });
    const start = await rig.startAsync(RepositoryEventKind.Commented);
    rig.answers.set("/issues/comments", [comment(1, "octocat", at(10), "pull/7#issuecomment-1"), comment(4, null, at(25), "issues/8#issuecomment-4"),
      comment(5, "octocat", at(26), "issues/9#issuecomment-5"), comment(6, "monalisa", at(27), "wiki/Home")]);
    rig.answers.set("/pulls/comments", [comment(1, "monalisa", at(20), "pull/7#discussion_r1")]);

    const { rows } = await rig.readAsync(RepositoryEventKind.Commented, start);

    assert.deepEqual(rows.map(t => [t.id, t.number, t.isPullRequest, t.canWrite, t.isOwn, t.isOnOwnItem]),
      [["issues-comment-1", 7, true, true, true, true], ["pulls-comment-1", 7, true, true, false, true], ["issues-comment-4", 8, false, false, false, false],
        ["issues-comment-5", 9, false, true, true, false]]);
  });

  it("answers each of two comments with the same time once, also when a read saw only one of them", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.Commented);
    const [first, second] = [comment(1, null, at(10), "issues/7#issuecomment-1"), comment(2, null, at(10), "issues/8#issuecomment-2")];
    rig.answers.set("/issues/comments", [first]);
    const [one, afterOne] = await rig.nextAsync(RepositoryEventKind.Commented, start);
    rig.answers.set("/issues/comments", [first, second]);
    const [two, afterTwo] = await rig.nextAsync(RepositoryEventKind.Commented, afterOne);
    const [three] = await rig.nextAsync(RepositoryEventKind.Commented, afterTwo);

    assert.deepEqual([one, two, three], [[7], [8], []]);
  });

  it("answers an item opened at the first read's newest time that showed only later", async () => {
    const rig = new Rig({ "/issues": [item(1, null, at(0))] });
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(1, null, at(0)), item(2, null, at(0))]);

    assert.deepEqual((await rig.nextAsync(RepositoryEventKind.IssueOpened, start))[0], [2]);
  });

  it("finds an opened issue behind more than a page of pull requests, and answers over 100 events in several reads, each once", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(1, null, at(1)), ...count(150, 2).map(t => item(t, null, at(2), true)), item(200, null, at(3))]);
    const [few, afterFew] = await rig.nextAsync(RepositoryEventKind.IssueOpened, start);
    rig.answers.set("/issues", [item(200, null, at(3)), ...count(260, 1000).map(t => item(t, null, at(4 + Math.floor((t - 1000) / 7))))]);
    const answered: number[] = [];
    let since = afterFew;
    for (const length of [100, 100, 60, 0]) {
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.IssueOpened, since);
      assert.equal(numbers.length, length);
      assert.ok(until.length <= 100_000);
      answered.push(...numbers);
      since = until;
    }

    assert.deepEqual(few, [1, 200]);
    assert.deepEqual(answered.toSorted((a, b) => a - b), count(260, 1000));
  });

  it("starts over and says so when more happened than it reads, and goes on from there", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    const many = count(1001).map(t => item(t, null, at(1, t % 60)));
    rig.answers.set("/issues", many);
    const restarted = await rig.readAsync(RepositoryEventKind.IssueOpened, start);
    rig.later();
    rig.answers.set("/issues", [...many, item(2000, null, at(5))]);

    assert.deepEqual([restarted.rows, restarted.isRestarted], [[], true]);
    assert.deepEqual((await rig.nextAsync(RepositoryEventKind.IssueOpened, restarted.until ?? ""))[0], [2000]);
  });

  it("answers 999 events that came at once after one, which fill the pages it reads, and starts over with one more", async () => {
    const cases: readonly (readonly [RepositoryEventKind, string, (id: number, createdAt: string) => Row])[] = [
      [RepositoryEventKind.Commented, "/issues/comments", (t, createdAt) => comment(t, null, createdAt, `issues/${t}#issuecomment-${t}`)],
      [RepositoryEventKind.Commented, "/pulls/comments", (t, createdAt) => comment(t, null, createdAt, `pull/${t}#discussion_r${t}`)],
      [RepositoryEventKind.IssueOpened, "/issues", (t, createdAt) => item(t, null, createdAt)], [RepositoryEventKind.PullRequestOpened, "/pulls", (t, createdAt) => item(t, null, createdAt)]];
    for (const [kind, path, rowOf] of cases) {
      const rig = new Rig({ [path]: [rowOf(1, at(0))] });
      const start = await rig.startAsync(kind);
      rig.answers.set(path, [rowOf(1, at(0)), ...count(999, 2).map(t => rowOf(t, at(1, t % 60)))]);
      const answered = new Set<number>();
      let place = start;
      for (let batch = 1; ; batch++) {
        const [numbers, next] = await rig.nextAsync(kind, place);
        if (numbers.length === 0)
          break;
        const before = answered.size;
        numbers.forEach(t => answered.add(t));
        assert.deepEqual([answered.size - before, answered.size <= 999], [numbers.length, true], `${path}, batch ${batch}`);
        place = next;
      }
      rig.answers.set(path, [rowOf(1, at(0)), ...count(1000, 2).map(t => rowOf(t, at(1, t % 60)))]);

      assert.deepEqual([...answered].toSorted((a, b) => a - b), count(999, 2), path);
      assert.equal((await rig.readAsync(kind, start)).isRestarted, true, path);
    }
  });

  it("goes on after a rename, and starts over for another repository at the address and for a place it can't read", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(1, null, at(1))]);
    rig.answers.set("", { ...shown, full_name: "octocat/renamed" });
    const renamed = await rig.readAsync(RepositoryEventKind.IssueOpened, start);
    rig.answers.set("", { ...shown, id: 43 });

    assert.deepEqual([renamed.rows.map(t => t.number), renamed.isRestarted], [[1], false]);
    for (const since of [start, "1790000000000", "{", "{}"]) {
      const other = await rig.readAsync(RepositoryEventKind.IssueOpened, since);
      assert.deepEqual([other.rows, other.isRestarted], [[], true]);
      assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, other.until)).isRestarted, false);
    }
    rig.answers.delete("/issues");
    rig.later();
    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, start), new HostRepositoryEvents([], start));
  });

  it("answers nothing and keeps its place when the address changes hands or the repository goes away during the read", async () => {
    for (const next of [{ ...shown, id: 43 }, undefined]) {
      const rig = new Rig({ "/collaborators/monalisa/permission": { permission: "write" } });
      const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
      rig.answers.set("/issues", () => {
        if (next === undefined)
          rig.answers.delete("");
        else
          rig.answers.set("", next);
        return [item(1, "monalisa", at(1))];
      });

      assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, start), new HostRepositoryEvents([], start));
    }
  });

  it("asks again who can write for every answer, so somebody who lost access a moment ago can't", async () => {
    const rig = new Rig({ "/collaborators/monalisa/permission": { permission: "write" } });
    const [issues, pulls] = [await rig.startAsync(RepositoryEventKind.IssueOpened), await rig.startAsync(RepositoryEventKind.PullRequestOpened)];
    rig.answers.set("/issues", [item(1, "monalisa", at(1))]);
    rig.answers.set("/pulls", [pull(2, "monalisa")].map(t => ({ ...t, created_at: at(2) })));
    const before = await rig.readAsync(RepositoryEventKind.IssueOpened, issues);
    rig.answers.set("/collaborators/monalisa/permission", { permission: "read" });
    const after = await rig.readAsync(RepositoryEventKind.PullRequestOpened, pulls);

    assert.deepEqual([before, after].map(t => t.rows.map(u => u.canWrite)), [[true], [false]]);
  });

  it("keeps the events for later while the request limit is nearly used up, and then asks who can write", async () => {
    const rig = new Rig({ "/collaborators/monalisa/permission": { permission: "write" } });
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(1, "monalisa", at(1))]);
    rig.remaining = 50;
    rig.resetAt = Date.now() / 1000 + 30;
    const waiting = await rig.readAsync(RepositoryEventKind.IssueOpened, start);
    const asked = [...rig.asked];
    const stillWaiting = await rig.readAsync(RepositoryEventKind.IssueOpened, start);
    rig.answers.set("/collaborators/monalisa/permission", { permission: "none" });

    assert.deepEqual([waiting, stillWaiting], [new HostRepositoryEvents([], start), new HostRepositoryEvents([], start)]);
    assert.deepEqual([asked, rig.asked], [[""], [""]]);
    rig.later();
    rig.remaining = 5000;
    assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, start)).rows.map(t => [t.number, t.canWrite]), [[1, false]]);
  });

  it("says nobody can write when GitHub doesn't tell what the signed-in account or the author may do, or the account can't itself", async () => {
    for (const [repository, isAsked] of [[{ id: 42, permissions: null }, false], [{ id: 42, permissions: { push: false } }, false], [shown, true]] as const) {
      const rig = new Rig({ "": repository });
      const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
      rig.answers.set("/issues", [item(8, "monalisa", at(10))]);

      assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, start)).rows.map(t => t.canWrite), [false]);
      assert.equal(rig.asked.includes("/collaborators/monalisa/permission"), isAsked);
    }
  });

  it("answers a pull request once all its checks ended after the first read, by whether one failed, for the pull request's author", async () => {
    const rig = new Rig({ "/pulls": [pull(1, "stranger"), pull(2), pull(3), pull(4), pull(5), pull(6)], "/collaborators/octocat/permission": { permission: "write" },
      "/collaborators/stranger/permission": { permission: "none" }, "/commits/c1/check-runs": checks(check(1, "failure", at(10))),
      "/commits/c2/check-runs": checks(check(2, "success", at(10)), check(3, "failure", at(20))), "/commits/c3/check-runs": checks(check(4, "failure", at(10)), check(5, null, null)),
      "/commits/c4/check-runs": checks(check(6, "success", at(15))), "/commits/c5/check-runs": checks(check(7, "success", "2026-12-28T09:59:00Z")),
      "/commits/c6/check-runs": checks(check(8, "skipped", at(10))) });
    const [failedStart, passedStart] = [await rig.startAsync(RepositoryEventKind.ChecksFailed), await rig.startAsync(RepositoryEventKind.ChecksPassed)];
    vi.setSystemTime(Date.parse(at(0)));
    const early = await rig.startAsync(RepositoryEventKind.ChecksPassed);

    const failed = await rig.readAsync(RepositoryEventKind.ChecksFailed, failedStart);

    assert.deepEqual(failed.rows.map(t => [t.number, t.canWrite, t.isOwn]), [[1, false, false], [2, true, true]]);
    for (const start of [passedStart, early])
      assert.deepEqual((await rig.readAsync(RepositoryEventKind.ChecksPassed, start)).rows.map(t => t.number), [4]);
  });

  it("answers a result once that shows only after a later one, and again when its checks ran again", async () => {
    const rig = new Rig({ "/pulls": [pull(1), pull(2)], "/commits/c1/check-runs": checks(check(1, null, null)), "/commits/c2/check-runs": checks(check(2, "success", at(20))) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const answered: (readonly number[])[] = [];
    for (const finishedAt of [null, at(10), null, at(30), null]) {
      if (finishedAt !== null)
        rig.answers.set("/commits/c1/check-runs", checks(check(1, "success", finishedAt)));
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
      answered.push(numbers);
      since = until;
    }

    assert.deepEqual(answered, [[2], [1], [], [1], []]);
  });

  it("answers no result while GitHub doesn't show all the check runs it counts, and answers it once it does", async () => {
    const first = count(100).map(t => check(t, "success", at(10)));
    const rest = checks(check(101, "success", at(10)));
    const partly: readonly (Row | undefined)[] = [undefined, { total_count: 101, check_runs: [] }, { total_count: 102, check_runs: [check(101, "success", at(10))] },
      { total_count: 101, check_runs: [check(1, "success", at(10))] }];
    for (const next of partly) {
      const rig = new Rig({ "/pulls": [pull(1)] });
      const start = await rig.startAsync(RepositoryEventKind.ChecksPassed);
      const showing = (second: Row | undefined): Answer => query => query.get("page") === null ? { total_count: 101, check_runs: first }
        : query.get("page") === "2" ? second : { total_count: 101, check_runs: [] };
      rig.answers.set("/commits/c1/check-runs", showing(next));
      const [none, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, start);
      rig.answers.set("/commits/c1/check-runs", showing({ ...rest, total_count: 101 }));

      assert.deepEqual([none, (await rig.nextAsync(RepositoryEventKind.ChecksPassed, until))[0]], [[], [1]]);
    }
  });

  it("answers nothing for a commit without check runs, and stops at 1,000 of them", async () => {
    const rig = new Rig({ "/pulls": [pull(1), pull(2)], "/commits/c1/check-runs": checks(),
      "/commits/c2/check-runs": query => ({ total_count: 1500, check_runs: count(100, Number(query.get("page") ?? 1) * 1000).map(t => check(t, "success", at(10))) }) });
    const start = await rig.startAsync(RepositoryEventKind.ChecksPassed);

    assert.deepEqual((await rig.readAsync(RepositoryEventKind.ChecksPassed, start)).rows, []);
    assert.equal(rig.asked.filter(t => t === "/commits/c2/check-runs").length, 10);
  });

  it("asks at most 200 times in a read and five at a time over all reads, and reaches every pull request in the next ones", async () => {
    const rig = new Rig({ "/pulls": count(250).map(t => pull(t)), ...passed(count(250), at(10)) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const other = since;
    const answered: number[] = [];
    for (let read = 0; read < 12; read++) {
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
      answered.push(...numbers);
      since = until;
    }
    await Promise.all([other, other, other].map(t => rig.readAsync(RepositoryEventKind.ChecksPassed, t)));

    assert.deepEqual(answered.toSorted((a, b) => a - b), count(250));
    assert.equal(rig.mostAtOnce, 5);
  });

  it("answers only as many comments as it can ask about in a read, and the others in the next", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.Commented);
    rig.answers.set("/issues/comments", count(100).map(t => comment(t, `author-${t}`, at(1, t % 60), `issues/${t}#issuecomment-${t}`)));
    for (const isMoved of [false, true]) {
      rig.isMoved = isMoved;
      const answered: number[] = [];
      let since = start;
      for (const isAll of [false, false, true]) {
        const [numbers, until] = await rig.nextAsync(RepositoryEventKind.Commented, since);
        answered.push(...numbers);
        since = until;
        assert.equal(answered.length === 100, isAll);
      }
      assert.deepEqual(answered.toSorted((a, b) => a - b), count(100));
    }
  });

  it("goes on from the place of a reader that has ended, as after the app started again", async () => {
    const start = await new Rig().startAsync(RepositoryEventKind.IssueOpened);
    const next = new Rig({ "/issues": [item(1, null, at(1))] });

    assert.deepEqual((await next.nextAsync(RepositoryEventKind.IssueOpened, start))[0], [1]);
  });

  it("answers no issue from before a second first read, although the first one was a moment ago", async () => {
    const rig = new Rig({ "/issues": [item(1, null, at(0))] });
    await rig.readAsync(RepositoryEventKind.IssueOpened, null);
    rig.answers.set("/issues", [item(1, null, at(0)), item(2, null, at(1))]);
    const { until } = await rig.readAsync(RepositoryEventKind.IssueOpened, null);
    rig.later();

    assert.deepEqual((await rig.nextAsync(RepositoryEventKind.IssueOpened, until ?? ""))[0], []);
  });

  it("answers a comment with the time of over 150 answered ones once", async () => {
    const rig = new Rig();
    let since = await rig.startAsync(RepositoryEventKind.Commented);
    const many = count(151).map(t => comment(t, null, at(10), `issues/7#issuecomment-${t}`));
    const lengths: number[] = [];
    for (const rows of [many, many, many, [...many, comment(152, null, at(10), "issues/8#issuecomment-152")], [...many, comment(152, null, at(10), "issues/8#issuecomment-152")]]) {
      rig.answers.set("/issues/comments", rows);
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.Commented, since);
      lengths.push(numbers.length);
      since = until;
    }

    assert.deepEqual(lengths, [100, 51, 0, 1, 0]);
  });

  it("answers 990 comments of a conversation and 990 of code, each once, with a place that stays short enough", async () => {
    const rig = new Rig({ "/issues/7": item(7, "octocat", at(0)), "/collaborators/monalisa/permission": { permission: "write" } });
    let since = await rig.startAsync(RepositoryEventKind.Commented);
    for (const [path, place] of [["/issues/comments", "pull/7#issuecomment-"], ["/pulls/comments", "pull/7#discussion_r"]] as const)
      rig.answers.set(path, count(990).map(t => comment(4_000_000_000 + t, "monalisa", at(1, t), `${place}${t}`)));
    const answered = new Set<string>();
    for (let read = 0; read < 20; read++) {
      const { rows, until, isRestarted } = HostRepositoryEvents.fromJson((await rig.readAsync(RepositoryEventKind.Commented, since)).toJson());
      assert.deepEqual([isRestarted, rows.some(t => answered.has(t.id))], [false, false]);
      for (const row of rows)
        answered.add(row.id);
      since = until ?? "";
      rig.later();
    }

    assert.equal(answered.size, 1980);
  });

  it("answers a check's result once after over 150 later ones, with their time or an earlier one", async () => {
    const rig = new Rig({ "/pulls": count(160).map(t => pull(t)), ...passed(count(158, 3), at(10)), "/commits/c1/check-runs": { total_count: 2, check_runs: [check(1, "success", at(5))] } });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const readAllAsync = async (): Promise<readonly number[]> => {
      const answered: number[] = [];
      for (let read = 0; read < 8; read++) {
        const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
        answered.push(...numbers);
        since = until;
      }
      return answered.toSorted((a, b) => a - b);
    };
    const early = await readAllAsync();
    rig.answers.set("/commits/c1/check-runs", checks(check(1, "success", at(5)), check(2, "success", at(5))));
    rig.answers.set("/commits/c2/check-runs", checks(check(2, "success", at(10))));

    assert.deepEqual([early, await readAllAsync(), await readAllAsync()], [count(158, 3), [1, 2], []]);
  });

  it("reaches a result on the eleventh page of open pull requests, and one on the first page again after it", async () => {
    const rig = new Rig({ "/pulls": count(1001).map(t => pull(t)), ...Object.fromEntries(count(1001).map(t => [`/commits/c${t}/check-runs`, checks()])), ...passed([1001], at(10)) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const answered: number[] = [];
    for (let read = 0; read < 26; read++) {
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
      answered.push(...numbers);
      since = until;
      if (numbers.length > 0)
        rig.answers.set("/commits/c1/check-runs", checks(check(1, "success", at(20))));
    }

    assert.deepEqual(answered, [1001, 1]);
  });

  it("answers a pull request once that moves to the next page during the read", async () => {
    const rig = new Rig({ "/pulls": query => query.get("page") === "2" ? [pull(95)] : count(100).map(t => pull(t)),
      ...Object.fromEntries(count(100).map(t => [`/commits/c${t}/check-runs`, checks()])), ...passed([95], at(10)) });
    const start = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const [first, between] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, start);

    assert.deepEqual([first, (await rig.nextAsync(RepositoryEventKind.ChecksPassed, between))[0]], [[], [95]]);
  });

  it("starts over and says so once new results make a full place too long, and goes on from there", async () => {
    const rig = new Rig({ "/pulls": count(3).map(t => pull(t)), ...passed(count(3), at(0, 30)) });
    const place = JSON.parse(await rig.startAsync(RepositoryEventKind.ChecksPassed));
    const seen = count(3000, 1000).map(t => ({ id: `${t}:${"c".repeat(12)}`, at: place.from }));
    while (JSON.stringify({ ...place, seen }).length > HostRepositoryEvents.maximumUntilLength)
      seen.pop();
    const full = HostRepositoryEvents.fromJson(new HostRepositoryEvents([], JSON.stringify({ ...place, seen })).toJson()).until ?? "";
    assert.ok(full.length > HostRepositoryEvents.maximumUntilLength - 100);

    const { rows, until, isRestarted } = HostRepositoryEvents.fromJson((await rig.readAsync(RepositoryEventKind.ChecksPassed, full)).toJson());
    rig.later();
    rig.answers.set("/pulls", count(4).map(t => pull(t)));
    rig.answers.set("/commits/c4/check-runs", checks(check(4, "success", at(10))));

    assert.deepEqual([rows, isRestarted, (await rig.nextAsync(RepositoryEventKind.ChecksPassed, until ?? ""))[0]], [[], true, [4]]);
  });

  it("answers nothing old after a start or a restart with over a page at the newest time, and then one new at that time", async () => {
    const cases: readonly (readonly [RepositoryEventKind, string, (id: number) => Row])[] = [
      [RepositoryEventKind.Commented, "/pulls/comments", t => comment(t, null, at(0), `pull/${t}#discussion_r${t}`)],
      [RepositoryEventKind.IssueOpened, "/issues", t => item(t, null, at(0))], [RepositoryEventKind.PullRequestOpened, "/pulls", t => item(t, null, at(0))]];
    for (const [kind, path, rowOf] of cases) {
      for (const since of [null, "lost"]) {
        const rig = new Rig({ [path]: count(101).map(rowOf) });
        const { until, isRestarted } = await rig.readAsync(kind, since);
        rig.later();
        const [unchanged, next] = await rig.nextAsync(kind, until ?? "");
        rig.answers.set(path, count(102).map(rowOf));

        assert.deepEqual([isRestarted, unchanged, (await rig.nextAsync(kind, next))[0]], [since !== null, [], [102]]);
      }
    }
  });

  it("starts just after the newest time when more happened then than it reads or its place can hold", async () => {
    const commentOf = (id: number, minute: number): Row => comment(10_000_000_000 + id, null, at(minute), `issues/${id}#issuecomment-${id}`);
    for (const [length, isInBoth] of [[999, true], [1000, true], [1001, false]] as const) {
      const rows = count(length).map(t => commentOf(t, 0));
      const rig = new Rig({ "/issues/comments": rows, "/pulls/comments": isInBoth ? rows : [] });
      const [unchanged, next] = await rig.nextAsync(RepositoryEventKind.Commented, await rig.startAsync(RepositoryEventKind.Commented));
      rig.answers.set("/issues/comments", [commentOf(length + 1, 1), ...rows]);

      assert.deepEqual([unchanged, (await rig.nextAsync(RepositoryEventKind.Commented, next))[0]], [[], [length + 1]]);
    }
  });

  it("holds the newest time of one list of comments beside an older one with more than it reads", async () => {
    for (const since of [null, "lost"]) {
      const commentAt = (id: number): Row => comment(id, null, at(1), `pull/${id}#discussion_r${id}`);
      const rig = new Rig({ "/issues/comments": count(1001).map(t => comment(t, null, at(0), `issues/${t}#issuecomment-${t}`)), "/pulls/comments": [commentAt(2001)] });
      const { until } = await rig.readAsync(RepositoryEventKind.Commented, since);
      rig.later();
      rig.answers.set("/pulls/comments", [commentAt(2001), commentAt(2002)]);

      assert.deepEqual((await rig.nextAsync(RepositoryEventKind.Commented, until ?? ""))[0], [2002]);
    }
  });

  it("heeds the lowest limit GitHub told for a time, whichever answer arrives last", async () => {
    for (const path of ["/issues/comments", "/pulls/comments"]) {
      for (const [remaining, sooner] of [[100, 0], [5000, 10]] as const) {
        const rig = new Rig();
        const start = await rig.startAsync(RepositoryEventKind.Commented);
        rig.answers.set("/issues/comments", [comment(1, null, at(1), "issues/1#issuecomment-1")]);
        rig.resetAt += 30;
        const late = new LateAnswer(path, remaining, rig.resetAt - sooner);
        rig.late = late;
        const other = path === "/issues/comments" ? "/pulls/comments" : "/issues/comments";
        const answer = rig.answers.get(other);
        rig.refusals.set(other, () => late.afterReading(answer, { "X-RateLimit-Remaining": "99", "X-RateLimit-Reset": String(rig.resetAt) }));
        const waiting = await rig.readAsync(RepositoryEventKind.Commented, start).finally(() => late.release());

        assert.deepEqual([waiting, rig.asked.toSorted()], [new HostRepositoryEvents([], start), ["", "/issues/comments", "/pulls/comments"]]);
        rig.later();
        rig.late = null;
        rig.refusals.clear();
        assert.deepEqual((await rig.nextAsync(RepositoryEventKind.Commented, start))[0], [1]);
      }
    }
  });

  it("rejects a first read with when to ask again while the request limit is low, asking no more until then", async () => {
    for (const kind of kinds) {
      const rig = new Rig();
      rig.remaining = 50;
      rig.resetAt = Date.now() / 1000 + 30;
      const until = rig.resetAt * 1000;
      if (kind === RepositoryEventKind.ChecksPassed || kind === RepositoryEventKind.ChecksFailed)
        await rig.startAsync(kind === RepositoryEventKind.ChecksPassed ? RepositoryEventKind.ChecksFailed : RepositoryEventKind.ChecksPassed, false);
      else
        await assert.rejects(rig.readAsync(kind, null), t => t instanceof GitHubRateLimitedException && t.until === until);
      await assert.rejects(rig.readAsync(kind, null), t => t instanceof GitHubRateLimitedException && t.until === until);

      assert.deepEqual(rig.asked, [""]);
      rig.later();
      rig.remaining = 5000;
      await rig.startAsync(kind);
    }
  });

  it("follows no redirect that says the request limit got low, and keeps its place", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.isMoved = true;
    rig.remaining = 50;

    assert.deepEqual([await rig.readAsync(RepositoryEventKind.IssueOpened, start), rig.asked], [new HostRepositoryEvents([], start), [""]]);
  });

  it("chooses among several accounts within the same requests and the same five at a time", async () => {
    const start = await new Rig().startAsync(RepositoryEventKind.Commented);
    const rig = new Rig({ "/issues/comments": count(99).map(t => comment(t, `author-${t}`, at(1, t % 60), `issues/${t}#issuecomment-${t}`)) });
    await rig.useAccountsAsync();
    rig.isMoved = true;
    const [numbers] = await rig.nextAsync(RepositoryEventKind.Commented, start);
    await Promise.all(count(6).map(t => rig.events.readAsync("github.com", `octocat/other-${t}`, RepositoryEventKind.IssueOpened, null, signal)));

    assert.deepEqual([numbers.length > 0, rig.asked.length, rig.mostAtOnce], [true, 18, 5]);
  });

  it("waits with the choice of the account once the request limit gets low, without a wrong choice for any other read", async () => {
    const rig = new Rig();
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    const accounts = await rig.useAccountsAsync();
    rig.isMoved = true;
    rig.remaining = 50;
    rig.resetAt = Date.now() / 1000 + 30;
    const [first, next, other] = await Promise.allSettled([rig.readAsync(RepositoryEventKind.IssueOpened, null), rig.readAsync(RepositoryEventKind.IssueOpened, start),
      accounts.accountForAsync("github.com", "octocat/hello-world", signal)]);

    assert.ok(first.status === "rejected" && first.reason instanceof GitHubRateLimitedException && first.reason.until === rig.resetAt * 1000);
    assert.deepEqual([next, other], [{ status: "fulfilled", value: new HostRepositoryEvents([], start) }, { status: "fulfilled", value: 2 }]);
  });

  it("stops asking and keeps its place once the request limit gets low during a read", async () => {
    const comments = count(100).map(t => comment(t, `author-${t}`, at(1, t % 60), `issues/${t}#issuecomment-${t}`));
    const cases: readonly (readonly [RepositoryEventKind, string, number])[] = [[RepositoryEventKind.ChecksPassed, "/pulls", 10], [RepositoryEventKind.ChecksPassed, "/commits/c1/check-runs", 10],
      [RepositoryEventKind.Commented, "/issues/1", 10], [RepositoryEventKind.Commented, "/collaborators/author-1/permission", 60]];
    for (const [kind, path, most] of cases) {
      const rig = new Rig({ "/pulls": count(90).map(t => pull(t)), ...passed(count(90), at(10)) });
      const start = await rig.startAsync(kind);
      rig.answers.set("/issues/comments", comments);
      const answer = rig.answers.get(path);
      rig.answers.set(path, query => {
        rig.remaining = 50;
        return typeof answer === "object" && Array.isArray(answer) ? answer.slice(0, Number(query.get("per_page"))) : answer ?? { permission: "write", user: null };
      });

      assert.deepEqual(await rig.readAsync(kind, start), new HostRepositoryEvents([], start));
      assert.ok(rig.asked.length <= most, `${path}: ${rig.asked.length}`);
    }
  });

  it("answers signed out without asking GitHub, and not visible for a repository or a list it doesn't show", async () => {
    const signedOut = new Rig({}, null);

    assert.deepEqual([await signedOut.readAsync(RepositoryEventKind.Commented, null), signedOut.asked], [HostRepositoryEvents.signedOut(), []]);
    for (const kind of kinds) {
      const hidden = new Rig();
      const start = await hidden.startAsync(kind);
      for (const path of ["/issues", "/pulls", "/pulls/comments"])
        hidden.answers.delete(path);
      assert.deepEqual(await hidden.readAsync(kind, start), new HostRepositoryEvents([], start));
      hidden.answers.delete("");
      for (const since of [start, null])
        assert.deepEqual(await hidden.readAsync(kind, since), HostRepositoryEvents.unseen());
    }
    const listless = new Rig();
    listless.answers.delete("/issues");
    assert.deepEqual(await listless.readAsync(RepositoryEventKind.IssueOpened, null), HostRepositoryEvents.unseen());
  });

  it("answers not visible, without asking GitHub, for a server it doesn't serve and for what is no repository's path", async () => {
    const rig = new Rig();
    rig.signIn.choose("git.example.com", "octocat/hello-world", new SignedInAccount(2, "octocat", "other"));

    assert.deepEqual(await rig.events.readAsync("git.example.com", "octocat/hello-world", RepositoryEventKind.IssueOpened, null, signal), HostRepositoryEvents.unseen());
    assert.deepEqual(await rig.events.readAsync("github.com", "octocat", RepositoryEventKind.IssueOpened, null, signal), HostRepositoryEvents.unseen());
    assert.deepEqual(rig.asked, []);
  });

  it("rejects with its reason a read withdrawn before it starts, without an account and from kept answers, and one withdrawn while it runs", async () => {
    const reason = new Error("Withdrawn.");
    const withdrawn = AbortSignal.abort(reason);
    const read = (rig: Rig, since: string | null, stopped: AbortSignal): Promise<HostRepositoryEvents> =>
      rig.events.readAsync("github.com", "octocat/hello-world", RepositoryEventKind.IssueOpened, since, stopped);
    const warm = new Rig();
    const { until } = await warm.readAsync(RepositoryEventKind.IssueOpened, null);
    warm.asked.length = 0;
    await assert.rejects(read(new Rig({}, null), null, withdrawn), reason);
    await assert.rejects(read(warm, until, withdrawn), reason);
    assert.deepEqual(warm.asked, []);

    const stop = new AbortController();
    warm.later();
    warm.answers.set("/issues", () => {
      stop.abort(reason);
      return [];
    });
    await assert.rejects(read(warm, until, stop.signal), reason);
  });

  it("rejects with when it can ask again once GitHub's limit is used up, also while it asks who can write", async () => {
    const reset = { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "4102444800" };
    for (const path of ["", "/issues", "/collaborators/monalisa/permission"]) {
      const rig = new Rig();
      const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
      rig.answers.set("/issues", [item(8, "monalisa", at(10))]);
      rig.refusals.set(path, () => FakeGitHub.json({ message: "API rate limit exceeded" }, 403, reset));

      await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, start), (error: unknown) => {
        assert.ok(error instanceof MethodFailureException);
        assert.deepEqual(error.failure.details, { rateLimitedUntil: 4_102_444_800_000 });
        return true;
      });
      assert.deepEqual(rig.signIn.refused, []);
    }
  });

  it("rejects and tells the accounts of a sign-in GitHub refuses", async () => {
    const rig = new Rig();
    rig.refusals.set("/issues", () => FakeGitHub.json({ message: "Bad credentials" }, 401));

    await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, null));
    assert.deepEqual(rig.signIn.refused, ["gho_token"]);
  });

  it("answers signed out when the account signs out during the read", async () => {
    const rig = new Rig({ "/issues": () => {
      rig.signIn.answer("token", null);
      return [];
    } });

    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, null), HostRepositoryEvents.signedOut());
  });

  it("answers signed out when the account signs out just before the read", async () => {
    const rig = new Rig();
    rig.signIn.signOut("gho_token");

    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, null), HostRepositoryEvents.signedOut());
  });
});
