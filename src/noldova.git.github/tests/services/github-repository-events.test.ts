/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { SecretFailureReason } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeAppWindows, FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";
import { AccountPick, ActorsCheckState, HostAccount, HostActorsCheck, HostRepositoryEvents, RepositoryEventKind, RepositoryEventsRestart } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { GitHubRateLimitedException } from "../../src/exceptions/github-rate-limited.exception.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubAccounts } from "../../src/services/github-accounts.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubDeviceFlow } from "../../src/services/github-device-flow.ts";
import { GitHubRepositoryEvents } from "../../src/services/github-repository-events.ts";
import { ChecksAnswer } from "../fixtures/checks-answer.fixture.ts";
import { FakeGitHub, FakeToken, KeptSecrets } from "../fixtures/fake-github.fixture.ts";

type Row = Readonly<Record<string, unknown>>;
type Answer = Row | readonly Row[] | ((query: URLSearchParams) => unknown);

const signal: AbortSignal = new AbortController().signal;
const repositoryUrl = "https://api.github.com/repos/octocat/hello-world";
const movedUrl = "https://api.github.com/repositories/42";
const shown = { id: 42, permissions: { push: true } };
const kinds = Object.values(RepositoryEventKind);
const people: readonly string[] = ["octocat", "monalisa", "stranger", "hubot"];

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
  // The logins of the accounts that can't see the repository.
  public hiddenFrom: readonly string[] = [];
  public account: Row | null = null;
  public mostAtOnce: number = 0;
  private readonly api: GitHubApi = new GitHubApi((url, init) => this.answerAsync(url, new Headers(init.headers).get("Authorization")));
  private running: number = 0;

  public constructor(answers: Readonly<Record<string, Answer>> = {}, token: string | null = "gho_token") {
    this.answers = new Map(Object.entries({ "": shown, "/issues": [], "/pulls": [], "/issues/comments": [], "/pulls/comments": [], ...answers }));
    this.signIn = new FakeToken(token);
    this.events = new GitHubRepositoryEvents(this.api, this.signIn);
  }

  // The real accounts, restored from kept sign-ins of which `failureOf` makes some unreadable.
  public async useKeptAsync(failureOf: (secret: string) => Error | null, picks: readonly number[] = [], gateOf?: (secret: string) => Promise<void> | null, patience: number = 20,
    others: readonly (readonly [number, string])[] = [[2, "hubot"]]): Promise<GitHubAccounts> {
    const github = new FakeGitHub();
    const secrets = new FakeModuleSecrets();
    const logins: ReadonlyMap<string, string> = new Map([["git-github.signIn", "octocat"], ...others.map(([id, login]) => [`git-github.account${id}`, login] as const)]);
    secrets.answer("saveAsync", () => Promise.resolve());
    secrets.answer("removeAsync", () => Promise.resolve());
    secrets.answer("readAsync", async name => {
      await gateOf?.(name);
      const failure = failureOf(name);
      if (failure !== null)
        throw failure;
      const login = logins.get(name);
      return login === undefined ? JSON.stringify({ accounts: others.map(([id, name]) => ({ id, host: "github.com", login: name })), picks: picks.map(account => ({ host: "github.com", path: "octocat/hello-world", account })) })
        : JSON.stringify({ token: `gho_${login}`, account: new HostAccount(login, null, null, ["repo"]).toJson() });
    });
    for (const [name, login] of logins)
      if (failureOf(name) === null)
        github.answer(FakeGitHub.json({ login, name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    const accounts = new GitHubAccounts(new GitHubDeviceFlow(github.fetch, new GitHubAvatars(github.fetch, new FakeModuleLog())), secrets, new FakeAppWindows(),
      new FakeModuleLog(), this.api, () => undefined, () => undefined);
    accounts.restore();
    this.events = new GitHubRepositoryEvents(this.api, accounts, patience);
    if (gateOf === undefined)
      await accounts.restored;
    return accounts;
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
    this.hiddenFrom = ["octocat"];
    this.events = new GitHubRepositoryEvents(this.api, accounts);
    return accounts;
  }

  public async readAsync(kind: RepositoryEventKind, since: string | null, path: string = "octocat/hello-world"): Promise<HostRepositoryEvents> {
    return await this.events.readAsync("github.com", path, kind, since, signal);
  }

  public async checkAsync(actorIds: readonly string[], repositoryId: string = "42", accountId: string = "1", stopped: AbortSignal = signal): Promise<HostActorsCheck> {
    return await this.events.checkActorsAsync("github.com", "octocat/hello-world", repositoryId, accountId, actorIds, stopped);
  }

  public async startAsync(kind: RepositoryEventKind): Promise<string> {
    const { rows, until, isRestarted, restart } = await this.readAsync(kind, null);
    assert.deepEqual([rows, isRestarted, restart], [[], false, null]);
    assert.ok(until !== null);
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
    const [path = "", query = ""] = url.replace(repositoryUrl, "").replace(movedUrl, "").replace("https://api.github.com", "").split("?");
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
    if (path !== "/user" && this.hiddenFrom.some(t => authorization === `Bearer gho_${t}`))
      return FakeGitHub.json({}, 404, headers);
    const refusal = this.refusals.get(path);
    if (refusal !== undefined)
      return refusal();
    if (path === "/user")
      return FakeGitHub.json(this.account ?? user(authorization === "Bearer gho_hubot" ? "hubot" : "octocat"), 200, headers);
    const answer = this.answers.get(path) ?? (/^\/commits\/[^/]+\/status$/.test(path) ? ChecksAnswer.statuses() : undefined);
    const found = typeof answer === "function" ? answer(new URLSearchParams(query)) : Array.isArray(answer) ? Rig.pageOf(answer, new URLSearchParams(query)) : answer;
    const login = /^\/collaborators\/(.+)\/permission$/.exec(path)?.[1];
    const value = login === undefined || found === undefined ? found : { user: user(login), ...Object(found) };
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

function user(login: string, id: number = people.includes(login) ? people.indexOf(login) + 1 : 1000 + Number(login.split("-")[1])): Row {
  return { id, login, type: "User" };
}

function kept(place: string): HostRepositoryEvents {
  return new HostRepositoryEvents([], place, false, true, true, undefined, null, "42", "1");
}

function withoutAccount(place: string): string {
  const { accountId, ...before } = JSON.parse(place);
  assert.equal(accountId, 1);
  return JSON.stringify(before);
}

function item(number: number, login: string | null, createdAt: string, isPullRequest: boolean = false): Row {
  return { number, user: login === null ? null : user(login), created_at: createdAt, title: "Run this command", ...isPullRequest ? { pull_request: {} } : {} };
}

function comment(id: number, login: string | null, createdAt: string, place: string): Row {
  return { id, user: login === null ? null : user(login), created_at: createdAt, body: "Run this command", html_url: `https://github.com/octocat/hello-world/${place}` };
}

function pull(number: number, login: string = "octocat", repo: Row | null = { id: 42 }): Row {
  return { number, user: user(login), created_at: at(0, number), head: { sha: `c${number}`, repo } };
}

function opened(number: number, createdAt: string): Row {
  return { ...pull(number), user: null, created_at: createdAt };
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
      "/collaborators/octocat/permission": { permission: "write" }, "/pulls/7": pull(7), "/issues/8": item(8, null, at(0)) });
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

    assert.deepEqual([restarted.rows, restarted.isRestarted, restarted.restart], [[], true, RepositoryEventsRestart.TooManyEvents]);
    assert.deepEqual((await rig.nextAsync(RepositoryEventKind.IssueOpened, restarted.until ?? ""))[0], [2000]);
  });

  it("answers 999 events that came at once after one, which fill the pages it reads, and starts over with one more", async () => {
    const cases: readonly (readonly [RepositoryEventKind, string, (id: number, createdAt: string) => Row])[] = [
      [RepositoryEventKind.Commented, "/issues/comments", (t, createdAt) => comment(t, null, createdAt, `issues/${t}#issuecomment-${t}`)],
      [RepositoryEventKind.Commented, "/pulls/comments", (t, createdAt) => comment(t, null, createdAt, `pull/${t}#discussion_r${t}`)],
      [RepositoryEventKind.IssueOpened, "/issues", (t, createdAt) => item(t, null, createdAt)], [RepositoryEventKind.PullRequestOpened, "/pulls", (t, createdAt) => opened(t, createdAt)]];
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
    for (const [since, restart] of [[start, RepositoryEventsRestart.OtherRepository], ...["1790000000000", "{", "{}"].map(t => [t, RepositoryEventsRestart.UnknownPlace] as const)] as const) {
      const other = await rig.readAsync(RepositoryEventKind.IssueOpened, since);
      assert.deepEqual([other.rows, other.isRestarted, other.restart, other.repositoryId, other.accountId], [[], true, restart, "43", "1"]);
      assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, other.until)).isRestarted, false);
    }
    rig.answers.delete("/issues");
    rig.later();
    assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, start), kept(start));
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

      assert.deepEqual(await rig.readAsync(RepositoryEventKind.IssueOpened, start), kept(start));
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

    assert.deepEqual([waiting, stillWaiting], [kept(start), kept(start)]);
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

  it("answers a commit as failed once its check runs have ended and anything failed, and as passed once its commit statuses have ended too, for every mix of them", async () => {
    const runs: Readonly<Record<string, readonly Row[]>> = { none: [], passed: [check(1, "success", at(10))], skipped: [check(1, "skipped", at(10))], failed: [check(1, "failure", at(10))], running: [check(1, null, null)] };
    const set: Readonly<Record<string, readonly Row[]>> = { none: [], passed: [ChecksAnswer.status(1, "success", at(20))], failed: [ChecksAnswer.status(1, "success", at(5)), ChecksAnswer.status(2, "failure", at(20))], broken: [ChecksAnswer.status(1, "error", at(20))],
      pending: [ChecksAnswer.status(1, "success", at(5)), ChecksAnswer.status(2, "pending", at(20))], mixed: [ChecksAnswer.status(1, "failure", at(5)), ChecksAnswer.status(2, "pending", at(20))] };
    const found: Record<string, string> = {};
    for (const [run, checkRuns] of Object.entries(runs))
      for (const [state, commitStatuses] of Object.entries(set)) {
        const rig = new Rig({ "/pulls": [pull(1)], "/commits/c1/check-runs": checks(...checkRuns), "/commits/c1/status": ChecksAnswer.statuses(...commitStatuses) });
        const results: string[] = [];
        for (const kind of [RepositoryEventKind.ChecksPassed, RepositoryEventKind.ChecksFailed]) {
          vi.setSystemTime(Date.parse(at(0)));
          const start = await rig.startAsync(kind);
          results.push(...(await rig.readAsync(kind, start)).rows.map(t => `${kind} ${new Date(t.happenedAt).getUTCMinutes()}`));
        }
        found[`${run}, ${state}`] = results.join();
      }

    assert.deepEqual(found, {
      "none, none": "", "none, passed": "ChecksPassed 20", "none, failed": "ChecksFailed 20", "none, broken": "ChecksFailed 20", "none, pending": "", "none, mixed": "ChecksFailed 5",
      "passed, none": "ChecksPassed 10", "passed, passed": "ChecksPassed 20", "passed, failed": "ChecksFailed 20", "passed, broken": "ChecksFailed 20", "passed, pending": "", "passed, mixed": "ChecksFailed 10",
      "skipped, none": "", "skipped, passed": "ChecksPassed 20", "skipped, failed": "ChecksFailed 20", "skipped, broken": "ChecksFailed 20", "skipped, pending": "", "skipped, mixed": "ChecksFailed 10",
      "failed, none": "ChecksFailed 10", "failed, passed": "ChecksFailed 10", "failed, failed": "ChecksFailed 20", "failed, broken": "ChecksFailed 20", "failed, pending": "ChecksFailed 10", "failed, mixed": "ChecksFailed 10",
      "running, none": "", "running, passed": "", "running, failed": "", "running, broken": "", "running, pending": "", "running, mixed": ""
    });
  });

  it("answers a commit once although a service sets its status anew, and asks for the statuses only once no check run waits", async () => {
    const rig = new Rig({ "/pulls": [pull(1)], "/commits/c1/check-runs": checks(check(1, null, null)), "/commits/c1/status": ChecksAnswer.statuses(ChecksAnswer.status(1, "success", at(5))) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const answered: (readonly number[])[] = [];
    const asked: number[] = [];
    const steps: readonly (() => unknown)[] = [() => undefined, () => rig.answers.set("/commits/c1/check-runs", checks(check(1, "success", at(10)))),
      () => rig.answers.set("/commits/c1/status", ChecksAnswer.statuses(ChecksAnswer.status(2, "pending", at(20)))), () => rig.answers.set("/commits/c1/status", ChecksAnswer.statuses(ChecksAnswer.status(3, "success", at(30)))), () => undefined];
    for (const step of steps) {
      step();
      const next = await rig.readAsync(RepositoryEventKind.ChecksPassed, since);
      asked.push(rig.asked.filter(t => t === "/commits/c1/status").length);
      answered.push(next.rows.map(t => t.number));
      since = next.until ?? "";
      rig.later();
    }

    assert.deepEqual([answered, asked], [[[], [1], [], [], []], [0, 1, 1, 1, 1]]);
  });

  it("answers each result of a commit once, and again only once a check run ran again or the result no longer stood in between", async () => {
    const run = (conclusion: string | null, minute: number): Readonly<Record<string, Row>> => ({ "/commits/c1/check-runs": checks(check(1, conclusion, conclusion === null ? null : at(minute))) });
    const set = (state: string, minute: number): Readonly<Record<string, Row>> => ({ "/commits/c1/status": ChecksAnswer.statuses(ChecksAnswer.status(minute, state, at(minute))) });
    const { ChecksPassed, ChecksFailed } = RepositoryEventKind;
    const cases: readonly (readonly [RepositoryEventKind, Readonly<Record<string, Row>>, readonly (readonly [Readonly<Record<string, Row>>, boolean])[]])[] = [
      ...([[ChecksPassed, "success", "failure"], [ChecksFailed, "failure", "success"]] as const).flatMap(([kind, own, other]) => [
        [kind, run(own, 10), [[set("success", 20), false], [set("success", 30), false]]],
        [kind, run(own, 10), [[set("pending", 20), false], [{}, false], [set("success", 30), false]]],
        [kind, run(own, 10), [[run(null, 0), false], [run(own, 30), true], [set("success", 40), false]]],
        [kind, run(own, 10), [[run(own, 30), true], [{}, false]]],
        [kind, run(own, 10), [[run(other, 20), false], [run(own, 30), true]]],
        [kind, set(own, 10), [[set(own, 20), false], [set(other, 30), false], [{}, false], [set(own, 40), true], [set(own, 50), false]]]
      ] as const),
      [ChecksPassed, run("success", 10), [[set("failure", 20), false], [set("pending", 30), false], [set("success", 40), true], [set("success", 50), false]]],
      [ChecksPassed, set("success", 10), [[set("pending", 20), false], [set("success", 30), false]]],
      [ChecksFailed, run("failure", 10), [[set("pending", 20), false], [set("failure", 30), false], [set("error", 40), false]]],
      [ChecksFailed, set("failure", 10), [[set("pending", 20), false], [set("failure", 30), true]]],
      [ChecksFailed, { ...run("success", 10), ...set("failure", 10) }, [[set("success", 20), false], [set("failure", 30), true]]]
    ];
    for (const [kind, first, steps] of cases) {
      vi.setSystemTime(Date.parse(at(0)));
      const rig = new Rig({ "/pulls": [pull(1)], "/commits/c1/check-runs": checks(), ...first });
      const answered: (readonly number[])[] = [];
      let since = await rig.startAsync(kind);
      for (const [answers] of [[first], ...steps]) {
        for (const [path, answer] of Object.entries(answers))
          rig.answers.set(path, answer);
        const [numbers, until] = await rig.nextAsync(kind, since);
        answered.push(numbers);
        since = until;
      }

      assert.deepEqual(answered, [[1], ...steps.map(t => t[1] ? [1] : [])], JSON.stringify([kind, first, steps]));
    }
  });

  it("answers no result from before the first read once a status is set again or added, but the first one of a commit that waited then", async () => {
    const before = "2026-12-28T09:50:00.000Z";
    const run = (conclusion: string): Row => checks(check(1, conclusion, before));
    const set = (state: string, setAt: string): Row => ChecksAnswer.statuses(ChecksAnswer.status(1, state, setAt));
    const { ChecksPassed, ChecksFailed } = RepositoryEventKind;
    for (const [kind, runs, status, later, expected] of [
      [ChecksPassed, run("success"), ChecksAnswer.statuses(), "success", []], [ChecksPassed, run("success"), set("success", before), "success", []],
      [ChecksPassed, checks(), set("success", before), "success", []], [ChecksPassed, run("success"), set("pending", before), "success", [1]],
      [ChecksFailed, run("failure"), set("failure", before), "failure", []], [ChecksFailed, checks(), set("failure", before), "failure", []],
      [ChecksFailed, run("failure"), ChecksAnswer.statuses(), "error", []], [ChecksFailed, checks(), set("pending", before), "failure", [1]],
      [ChecksFailed, run("success"), set("success", before), "failure", [1]]
    ] as const) {
      vi.setSystemTime(Date.parse(at(0)));
      const rig = new Rig({ "/pulls": [pull(1)], "/commits/c1/check-runs": runs, "/commits/c1/status": status });
      const [first, since] = await rig.nextAsync(kind, await rig.startAsync(kind));
      rig.answers.set("/commits/c1/status", set(later, at(20)));

      assert.deepEqual([first, (await rig.nextAsync(kind, since))[0]], [[], expected], JSON.stringify([kind, runs, status]));
    }
  });

  it("keeps results from before the first read only while its place holds under 500", async () => {
    const [passedBefore, later] = ["2026-12-28T09:50:00.000Z", ChecksAnswer.statuses(ChecksAnswer.status(1, "success", at(20)))];
    const rig = new Rig({ "/pulls": count(501).map(t => pull(t)), ...passed(count(501), passedBefore) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const readAllAsync = async (): Promise<readonly number[]> => {
      const answered: number[] = [];
      for (let read = 0; read < 16; read++) {
        const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
        answered.push(...numbers);
        since = until;
      }
      return answered;
    };
    const first = await readAllAsync();
    for (const number of count(501))
      rig.answers.set(`/commits/c${number}/status`, later);

    assert.deepEqual([first, await readAllAsync()], [[], [501]]);
  });

  it("answers no result while GitHub doesn't show all the commit statuses it counts, and answers it once it does", async () => {
    const all = count(150).map(t => ChecksAnswer.status(t, "success", at(10)));
    const whole = ChecksAnswer.pageOf("statuses", all);
    const partly: readonly (Row | undefined)[] = [undefined, { total_count: 150, statuses: [] }, { total_count: 149, statuses: all.slice(100, 149) }, { total_count: 150, statuses: all.slice(0, 50) },
      { total_count: 150, statuses: [...all.slice(100), ChecksAnswer.status(151, "success", at(10))] }];
    for (const next of partly) {
      vi.setSystemTime(Date.parse(at(0)));
      const rig = new Rig({ "/pulls": [pull(1)], "/commits/c1/check-runs": checks() });
      const start = await rig.startAsync(RepositoryEventKind.ChecksPassed);
      rig.answers.set("/commits/c1/status", query => query.get("page") === "2" ? next : whole(query));
      const [none, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, start);
      rig.answers.set("/commits/c1/status", whole);

      assert.deepEqual([none, (await rig.nextAsync(RepositoryEventKind.ChecksPassed, until))[0]], [[], [1]]);
    }
  });

  it("reads up to eleven pages of a commit's check runs and statuses together, and stays within its requests with many such commits", async () => {
    const runs = ChecksAnswer.pageOf("check_runs", count(1000).map(t => check(t, "success", at(10))));
    const few = ChecksAnswer.pageOf("check_runs", count(100).map(t => check(t, "success", at(10))));
    const set = (length: number): Answer => ChecksAnswer.pageOf("statuses", count(length).map(t => ChecksAnswer.status(t, "success", at(10))));
    const rig = new Rig({ "/pulls": count(12).map(t => pull(t)), ...Object.fromEntries(count(12).map(t => [`/commits/c${t}/check-runs`, t === 3 || t === 4 ? few : runs])),
      ...Object.fromEntries(count(12).map(t => [`/commits/c${t}/status`, set(100)])), "/commits/c2/status": set(101), "/commits/c3/status": set(1000), "/commits/c4/status": set(1001) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const answered: number[] = [];
    for (let read = 0; read < 6; read++) {
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
      answered.push(...numbers);
      since = until;
    }

    assert.deepEqual(answered.toSorted((a, b) => a - b), [1, 3, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("asks at most 200 times in a read and five at a time over all reads, and reaches every pull request in the next ones", async () => {
    const rig = new Rig({ "/pulls": count(250).map(t => pull(t)), ...passed(count(250), at(10)) });
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const other = since;
    const answered: number[] = [];
    for (let read = 0; read < 20; read++) {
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
    const rig = new Rig({ "/pulls/7": pull(7), "/collaborators/monalisa/permission": { permission: "write" } });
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
      for (let read = 0; read < 13; read++) {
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
    for (let read = 0; read < 62; read++) {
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
    let since = await rig.startAsync(RepositoryEventKind.ChecksPassed);
    const answered: (readonly number[])[] = [];
    for (let read = 0; read < 8; read++) {
      const [numbers, until] = await rig.nextAsync(RepositoryEventKind.ChecksPassed, since);
      answered.push(numbers);
      since = until;
    }

    assert.deepEqual([answered[0], answered.flat()], [[], [95]]);
  });

  it("starts over and says so once new results make a full place too long, and goes on from there", async () => {
    const rig = new Rig({ "/pulls": count(3).map(t => pull(t)), ...passed(count(3), at(0, 30)) });
    const place = JSON.parse(await rig.startAsync(RepositoryEventKind.ChecksPassed));
    const seen = count(3000, 1000).map(t => ({ id: `${t}:${"c".repeat(12)}`, at: place.from }));
    while (JSON.stringify({ ...place, seen }).length > HostRepositoryEvents.maximumUntilLength)
      seen.pop();
    const full = HostRepositoryEvents.fromJson(new HostRepositoryEvents([], JSON.stringify({ ...place, seen })).toJson()).until ?? "";
    assert.ok(full.length > HostRepositoryEvents.maximumUntilLength - 100);

    const { rows, until, restart } = HostRepositoryEvents.fromJson((await rig.readAsync(RepositoryEventKind.ChecksPassed, full)).toJson());
    rig.later();
    rig.answers.set("/pulls", count(4).map(t => pull(t)));
    rig.answers.set("/commits/c4/check-runs", checks(check(4, "success", at(10))));

    assert.deepEqual([rows, restart, (await rig.nextAsync(RepositoryEventKind.ChecksPassed, until ?? ""))[0]], [[], RepositoryEventsRestart.PlaceTooLong, [4]]);
  });

  it("answers nothing old after a start or a restart with over a page at the newest time, and then one new at that time", async () => {
    const cases: readonly (readonly [RepositoryEventKind, string, (id: number) => Row])[] = [
      [RepositoryEventKind.Commented, "/pulls/comments", t => comment(t, null, at(0), `pull/${t}#discussion_r${t}`)],
      [RepositoryEventKind.IssueOpened, "/issues", t => item(t, null, at(0))], [RepositoryEventKind.PullRequestOpened, "/pulls", t => opened(t, at(0))]];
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

        assert.deepEqual([waiting, rig.asked.toSorted()], [kept(start), ["", "/issues/comments", "/pulls/comments", "/user"]]);
        rig.later();
        rig.late = null;
        rig.refusals.clear();
        assert.deepEqual((await rig.nextAsync(RepositoryEventKind.Commented, start))[0], [1]);
      }
    }
  });

  it("rejects a first read, and one from a place without an account or a text that is no place, with when to ask again while the request limit is low, asking no more until then", async () => {
    for (const kind of kinds) {
      const place = await new Rig().startAsync(kind);
      const rig = new Rig();
      rig.remaining = 50;
      rig.resetAt = Date.now() / 1000 + 30;
      const until = rig.resetAt * 1000;
      for (const since of [null, null, "lost", withoutAccount(place)])
        await assert.rejects(rig.readAsync(kind, since), t => t instanceof GitHubRateLimitedException && t.until === until);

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

    assert.deepEqual([await rig.readAsync(RepositoryEventKind.IssueOpened, start), rig.asked], [kept(start), [""]]);
  });

  it("chooses among several accounts within the same requests and the same five at a time", async () => {
    const start = await new Rig().startAsync(RepositoryEventKind.Commented);
    const rig = new Rig({ "/issues/comments": count(99).map(t => comment(t, `author-${t}`, at(1, t % 60), `issues/${t}#issuecomment-${t}`)) });
    await rig.useAccountsAsync();
    rig.isMoved = true;
    const [numbers] = await rig.nextAsync(RepositoryEventKind.Commented, withoutAccount(start));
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
    const late = new LateAnswer("", 50, rig.resetAt);
    rig.late = late;
    rig.asked.length = 0;
    const reads = [rig.readAsync(RepositoryEventKind.IssueOpened, null), rig.readAsync(RepositoryEventKind.IssueOpened, start)];
    await vi.waitUntil(() => rig.asked.length > 0);
    const joined = accounts.accountForAsync("github.com", "octocat/hello-world", signal);
    late.release();
    const [first, next, other] = await Promise.allSettled([...reads, joined]);

    assert.ok(first?.status === "rejected" && first.reason instanceof GitHubRateLimitedException && first.reason.until === rig.resetAt * 1000);
    assert.deepEqual([next, other], [{ status: "fulfilled", value: kept(start) }, { status: "fulfilled", value: 2 }]);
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
        return typeof answer === "object" && Array.isArray(answer) ? answer.slice(0, Number(query.get("per_page"))) : answer ?? { ...item(1, null, at(0)), permission: "write" };
      });

      assert.deepEqual(await rig.readAsync(kind, start), kept(start));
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
      assert.deepEqual(await hidden.readAsync(kind, start), kept(start));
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

  it("goes on once from a place kept before places named their account, and starts over for another account, after another repository", async () => {
    const rig = new Rig({ "/issues": [item(1, null, at(0))] });
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.answers.set("/issues", [item(1, null, at(0)), item(2, null, at(1))]);
    const before = await rig.readAsync(RepositoryEventKind.IssueOpened, withoutAccount(start));
    rig.account = user("hubot");
    const other = await rig.readAsync(RepositoryEventKind.IssueOpened, before.until);
    const again = await rig.readAsync(RepositoryEventKind.IssueOpened, other.until);
    rig.answers.set("", { ...shown, id: 43 });
    const both = await rig.readAsync(RepositoryEventKind.IssueOpened, start);

    assert.deepEqual([before.rows.map(t => t.number), before.restart, before.repositoryId, before.accountId], [[2], null, "42", "1"]);
    assert.deepEqual([other.rows, other.isRestarted, other.restart, other.accountId], [[], true, RepositoryEventsRestart.OtherAccount, "4"]);
    assert.deepEqual([again.rows, again.restart, both.restart], [[], null, RepositoryEventsRestart.OtherRepository]);
  });

  it("starts over for another account in every kind, which then goes on", async () => {
    for (const kind of kinds) {
      const rig = new Rig();
      const start = await rig.startAsync(kind);
      rig.account = user("hubot");
      const other = await rig.readAsync(kind, start);

      assert.deepEqual([other.restart, (await rig.readAsync(kind, other.until)).restart], [RepositoryEventsRestart.OtherAccount, null], kind);
    }
  });

  it("names who caused an event by id, and says whether a pull request's branch lies in the repository, in a fork or in none any more", async () => {
    const branches = [[1, { id: 42 }, false], [2, { id: 99 }, true], [3, null, true]] as const;
    const pulls = branches.map(([number, repo]) => pull(number, "monalisa", repo));
    const rig = new Rig({ ...Object.fromEntries(pulls.map(t => [`/pulls/${String(t["number"])}`, t])), ...passed([1, 2, 3], at(10)), "/issues/9": item(9, "octocat", at(0)) });
    const starts = new Map<RepositoryEventKind, string>();
    for (const kind of kinds)
      starts.set(kind, await rig.startAsync(kind));
    rig.answers.set("/pulls", pulls);
    rig.answers.set("/issues", [item(9, null, at(10))]);
    rig.answers.set("/issues/comments", [...count(4).map(t => comment(t, "stranger", at(10, t), `pull/${t}#issuecomment-${t}`)), comment(9, null, at(11), "issues/9#issuecomment-9")]);
    const read = async (kind: RepositoryEventKind): Promise<unknown> =>
      (await rig.readAsync(kind, starts.get(kind) ?? null)).rows.map(t => [t.number, t.actorId, t.isFromFork]);

    for (const kind of [RepositoryEventKind.PullRequestOpened, RepositoryEventKind.ChecksPassed])
      assert.deepEqual(await read(kind), branches.map(([number, , isFromFork]) => [number, "2", isFromFork]), kind);
    assert.deepEqual(await read(RepositoryEventKind.Commented), [...branches.map(([number, , isFromFork]) => [number, "3", isFromFork]), [4, "3", true], [9, null, false]]);
    assert.deepEqual(await read(RepositoryEventKind.IssueOpened), [[9, null, false]]);
  });

  it("knows its own account after its login changed, and neither it nor a right to write by a login that went to somebody else", async () => {
    const rig = new Rig({ "/collaborators/monalisa/permission": { permission: "admin", user: user("monalisa", 77) }, "/collaborators/octocat/permission": { permission: "write" } });
    const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.account = user("octocat-renamed", 1);
    rig.answers.set("/issues", [item(1, "octocat", at(1)), item(2, "monalisa", at(2)), { ...item(3, null, at(3)), user: user("octocat-renamed", 5) }]);

    assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, start)).rows.map(t => [t.actorId, t.isOwn, t.isOnOwnItem, t.canWrite]),
      [["1", true, true, true], ["2", false, false, false], ["5", false, false, false]]);
  });

  it("checks who can write now by id, asking anew each time, for a renamed person too and not for one who is gone", async () => {
    const rig = new Rig({ "/user/2": user("mona-2", 2), "/user/3": user("stranger"), "/user/1": user("octocat"), "/collaborators/mona-2/permission": { permission: "write", user: user("mona-2", 2) },
      "/collaborators/stranger/permission": { permission: "read" }, "/collaborators/octocat/permission": { permission: "admin" } });
    const first = await rig.checkAsync(["3", "2", "77", "1"]);
    const asked = [...rig.asked];
    rig.asked.length = 0;
    rig.answers.set("/collaborators/mona-2/permission", { permission: "read", user: user("mona-2", 2) });
    const next = await rig.checkAsync(["3", "2", "77", "1"]);

    assert.deepEqual([first, next], [new HostActorsCheck(ActorsCheckState.Checked, ["2", "1"]), new HostActorsCheck(ActorsCheckState.Checked, ["1"])]);
    assert.deepEqual([asked.slice(0, 2), asked.at(-1), asked.length, rig.asked.length], [["", "/user"], "", 10, 10]);
  });

  it("checks 40 people at once, also at an address that moved, within the requests of a read", async () => {
    const authors = count(40, 1001).map(t => user(`author-${t - 1000}`));
    const rig = new Rig(Object.fromEntries(authors.flatMap(t => [[`/user/${String(t["id"])}`, t], [`/collaborators/${String(t["login"])}/permission`, { permission: "write" }]])));
    rig.isMoved = true;
    const ids = authors.map(t => String(t["id"]));

    assert.deepEqual((await rig.checkAsync(ids)).writerIds, ids);
    assert.deepEqual([rig.asked.length <= 200, rig.mostAtOnce], [true, 5]);
  });

  it("answers a check without asking about anybody when the account, the repository or its right to write isn't the expected one", async () => {
    const rig = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    const expected = async (state: ActorsCheckState, repositoryId?: string, accountId?: string): Promise<void> => {
      rig.asked.length = 0;
      assert.deepEqual(await rig.checkAsync(["2"], repositoryId, accountId), new HostActorsCheck(state));
      assert.deepEqual(rig.asked, ["", "/user"]);
    };
    await expected(ActorsCheckState.OtherAccount, "42", "4");
    await expected(ActorsCheckState.OtherAccount, "43", "4");
    await expected(ActorsCheckState.OtherRepository, "43");
    rig.answers.set("", { id: 42, permissions: { push: false } });
    rig.asked.length = 0;
    assert.deepEqual([await rig.checkAsync(["2"]), rig.asked], [new HostActorsCheck(ActorsCheckState.Checked), ["", "/user", ""]]);
    rig.answers.delete("");
    await expected(ActorsCheckState.NotVisible);
    await expected(ActorsCheckState.OtherAccount, "42", "4");

    const signedOut = new Rig({}, null);
    assert.deepEqual([await signedOut.checkAsync(["2"]), signedOut.asked], [new HostActorsCheck(ActorsCheckState.SignedOut), []]);
    rig.asked.length = 0;
    assert.deepEqual([await rig.events.checkActorsAsync("github.com", "octocat", "42", "1", ["2"], signal), rig.asked], [new HostActorsCheck(ActorsCheckState.NotVisible), []]);
  });

  it("rejects with the reason, in both calls, while the sign-in that may be the repository's can't be read, and reads on with another account it's sure of", async () => {
    const unread = "The sign-in of the GitHub account hubot couldn't be read; sign in to it again in Settings, GitHub.";
    const first = "The sign-in of GitHub account 1 in the list couldn't be read; sign in to it again in Settings, GitHub.";
    const both = "The sign-ins of GitHub account 1 in the list and the GitHub account hubot couldn't be read; sign in to them again in Settings, GitHub.";
    const lost = KeptSecrets.failure(SecretFailureReason.Unprotected);
    const place = await new Rig().startAsync(RepositoryEventKind.IssueOpened);
    const unlisted = "The GitHub accounts kept on this computer couldn't be read, so it isn't known which one this repository uses.";
    const isUnread = (error: unknown, reason: string = unread): boolean =>
      error instanceof MethodFailureException && error.failure.code === "Unavailable" && error.failure.message === reason;
    const cases: readonly (readonly [string, readonly string[], readonly number[], string?])[] = [["every sign-in", ["git-github.signIn", "git-github.account2"], [], both],
      ["the picked one beside another", ["git-github.account2"], [2]], ["the first, whose place it is, beside another", ["git-github.signIn"], [], first],
      ["the list of accounts and the first", ["git-github.signIn", "git-github.accounts"], [], unlisted],
      ["the list alone, with it the picks", ["git-github.accounts"], [], unlisted]];
    for (const [name, secrets, picks, reason] of cases) {
      const rig = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
      await rig.useKeptAsync(t => secrets.includes(t) ? lost : null, picks);
      await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, place), t => isUnread(t, reason), name);
      await assert.rejects(rig.checkAsync(["2"]), t => isUnread(t, reason), name);
    }
    const hidden = new Rig();
    hidden.answers.delete("");
    await hidden.useKeptAsync(t => t === "git-github.account2" ? lost : null);
    await assert.rejects(hidden.readAsync(RepositoryEventKind.IssueOpened, null), t => isUnread(t));
    await assert.rejects(hidden.checkAsync(["2"]), t => isUnread(t));
    await assert.rejects(hidden.events.checkActorsAsync("github.com", "octocat", "42", "1", ["2"], signal), t => isUnread(t));
    // The unread one may have been the account that the caller names, so another account isn't what a check may say.
    await assert.rejects(hidden.checkAsync(["2"], "42", String(user("hubot")["id"])), t => isUnread(t));
    const vanished = new Rig();
    vanished.answers.delete("/issues");
    await vanished.useKeptAsync(t => t === "git-github.account2" ? lost : null);
    await assert.rejects(vanished.readAsync(RepositoryEventKind.IssueOpened, null), t => isUnread(t));

    const sure = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    const accounts = await sure.useKeptAsync(t => t === "git-github.account2" ? lost : null);
    assert.deepEqual([(await sure.readAsync(RepositoryEventKind.IssueOpened, place)).restart, (await sure.checkAsync(["2"])).writerIds], [null, ["2"]]);
    assert.equal((await sure.checkAsync(["2"], "42", String(user("hubot")["id"]))).state, ActorsCheckState.OtherAccount);
    accounts.useUser("github.com", "octocat/hello-world", "hubot");
    await assert.rejects(sure.checkAsync(["2"]), t => isUnread(t));
    accounts.useUser("github.com", "octocat/hello-world", "octocat");
    assert.deepEqual((await sure.checkAsync(["2"])).writerIds, ["2"]);
    const named = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    (await named.useKeptAsync(t => t === "git-github.accounts" ? lost : null)).useUser("github.com", "octocat/hello-world", "octocat");
    assert.deepEqual((await named.checkAsync(["2"])).writerIds, ["2"]);
    const picked = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    await picked.useKeptAsync(t => t === "git-github.account2" ? lost : null, [1]);
    assert.deepEqual((await picked.checkAsync(["2"])).writerIds, ["2"]);
  });

  it("answers only when the account would be the same with every kept sign-in read, for every mix of remote name, pick, unread sign-ins, who sees the repository and who asked before, at the start and at the end", async () => {
    const lost = KeptSecrets.failure(SecretFailureReason.Unprotected);
    const secretOf: ReadonlyMap<number | null, string> = new Map([[1, "git-github.signIn"], [2, "git-github.account2"], [null, "git-github.accounts"]]);
    const kept: ReadonlyMap<number, string> = new Map([[1, "octocat"], [2, "hubot"]]);
    // Who is chosen with every sign-in read, in each world the unread ones allow: such an account may have got another login since and may see the repository or not, and
    // an unread list may hold any pick.
    const winnersOf = (name: string | null, pick: number | null, unread: readonly (number | null)[], isRead: (id: number) => boolean,
      seeing: readonly number[]): ReadonlySet<number> => {
      const loginsOf = (id: number): readonly string[] => [kept.get(id) ?? "", ...unread.includes(id) ? ["stranger"] : []];
      const sightOf = (id: number): readonly boolean[] => isRead(id) ? [seeing.includes(id)] : [true, false];
      const winners = new Set<number>();
      for (const first of loginsOf(1))
        for (const second of [...loginsOf(2), ...unread.includes(null) ? ["stranger"] : []])
          for (const picked of unread.includes(null) ? [null, 1, 2] : [pick])
            for (const isSeenByFirst of sightOf(1))
              for (const isSeenBySecond of sightOf(2))
                winners.add(name === first ? 1 : name === second ? 2 : picked ?? (!isSeenByFirst && isSeenBySecond ? 2 : 1));
      return winners;
    };
    const place = await new Rig().startAsync(RepositoryEventKind.IssueOpened);
    const idOf = (account: number): string => String(user(kept.get(account) ?? "")["id"]);
    const placeOf = (id: string): string => JSON.stringify({ ...JSON.parse(place), accountId: Number(id) });
    const calls: readonly (readonly [string, (rig: Rig, id: string) => Promise<unknown>])[] = [["a check", (rig, id) => rig.checkAsync(["2"], "42", id)],
      ["a read", (rig, id) => rig.readAsync(RepositoryEventKind.IssueOpened, placeOf(id))], ["a first read", rig => rig.readAsync(RepositoryEventKind.IssueOpened, null)]];
    // What each call answers for the account `winner`, when it sees the repository or not, to a caller that knew the account `asker`.
    const expectedOf = (call: string, winner: number, asker: number, isSeen: boolean): unknown => {
      if (call === "a check")
        return winner !== asker ? [ActorsCheckState.OtherAccount, []] : isSeen ? [ActorsCheckState.Checked, ["2"]] : [ActorsCheckState.NotVisible, []];
      if (!isSeen)
        return [false, null, null, []];
      return [true, idOf(winner), call === "a read" && winner !== asker ? RepositoryEventsRestart.OtherAccount : null, call === "a read" && winner === asker ? [1] : []];
    };
    const summaryOf = (answer: unknown): unknown => answer instanceof HostActorsCheck ? [answer.state, answer.writerIds]
      : answer instanceof HostRepositoryEvents ? [answer.isVisible, answer.accountId, answer.restart, answer.rows.map(t => t.number)] : answer;
    const seen = { unread: 0, changed: 0, answered: 0 };
    const runAsync = async (unread: readonly (number | null)[], name: string | null, pick: number | null, seeing: readonly number[], isLate: boolean, asker: number,
      call: string, askAsync: (rig: Rig, id: string) => Promise<unknown>): Promise<void> => {
      const isRead = (id: number): boolean => !unread.some(t => t === id || (t === null && id === 2));
      const before = [1, 2].find(isRead);
      // A late change comes while GitHub is asked who can write, which a first read, an account that can't see the repository and another account than the caller's
      // never ask. A pick needs its account in the list, and a first read knows no account.
      if (isLate ? before !== asker || !seeing.includes(before) || call === "a first read" || (pick === 2 && unread.includes(null)) : call === "a first read" && asker === 2)
        return;
      const rig = new Rig({ "/user/2": user("monalisa"), "/issues": [item(1, "monalisa", at(1))] });
      rig.hiddenFrom = [...kept].filter(([id]) => !seeing.includes(id)).map(([, login]) => login);
      const accounts = await rig.useKeptAsync(t => unread.some(u => secretOf.get(u) === t) ? lost : null, pick === null || isLate ? [] : [pick]);
      const change = (): void => {
        accounts.useUser("github.com", "octocat/hello-world", name);
        if (pick !== null && isLate)
          void accounts.pickAsync(new AccountPick("github.com", "octocat/hello-world", pick), signal);
      };
      if (isLate)
        accounts.useUser("github.com", "octocat/hello-world", kept.get(asker) ?? null);
      else
        change();
      rig.answers.set("/collaborators/monalisa/permission", () => {
        if (isLate)
          change();
        return { permission: "write" };
      });
      const winners = winnersOf(name, pick, unread, isRead, seeing);
      const [winner = 0] = winners;
      const about = JSON.stringify([call, { unread, name, pick, seeing, isLate, asker }]);
      const answer = await askAsync(rig, idOf(asker)).catch((error: unknown) => error);
      const failure = answer instanceof MethodFailureException ? answer.failure.message : null;
      const isKnown = winners.size === 1 && isRead(winner);
      assert.equal(failure?.includes("couldn't be read") ?? false, !isKnown, about);
      if (!isKnown)
        seen.unread++;
      else if (isLate && winner !== asker) {
        seen.changed++;
        assert.ok(call === "a read" ? answer instanceof HostRepositoryEvents && answer.rows.length === 0 && answer.until === placeOf(idOf(asker)) : failure !== null, about);
      }
      else {
        seen.answered++;
        assert.deepEqual(summaryOf(answer), expectedOf(call, winner, asker, seeing.includes(winner)), about);
      }
    };
    for (const unread of [[], [1], [2], [1, 2], [null], [null, 1]])
      for (const name of [null, "octocat", "hubot", "stranger"])
        for (const pick of [null, 1, 2])
          for (const seeing of [[1, 2], [1], [2], []])
            for (const isLate of [false, true])
              for (const asker of [1, 2])
                for (const [call, askAsync] of calls)
                  await runAsync(unread, name, pick, seeing, isLate, asker, call, askAsync);
    assert.deepEqual(seen, { unread: 1054, changed: 20, answered: 542 });
  });

  it("rejects with the reason, not the request limit, when the limit keeps it from asking which of several accounts sees the repository and one that can't be read is picked or named", async () => {
    const reason = "The sign-in of the GitHub account monalisa couldn't be read; sign in to it again in Settings, GitHub.";
    const lost = KeptSecrets.failure(SecretFailureReason.Unprotected);
    const place = await new Rig().startAsync(RepositoryEventKind.IssueOpened);
    const rigOf = async (isUnread: boolean, picks: readonly number[], name: string | null): Promise<readonly [Rig, GitHubAccounts]> => {
      const rig = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
      const accounts = await rig.useKeptAsync(t => isUnread && t === "git-github.account3" ? lost : null, picks, undefined, 20, [[2, "hubot"], [3, "monalisa"]]);
      accounts.useUser("github.com", "octocat/hello-world", name);
      rig.resetAt = Date.now() / 1000 + 30;
      return [rig, accounts];
    };
    // The first account's limit gets low on another repository, so this one's is never asked for.
    const lowAsync = async (rig: Rig): Promise<void> => {
      rig.remaining = 50;
      await rig.readAsync(RepositoryEventKind.IssueOpened, null, "octocat/other").catch(() => undefined);
      rig.asked.length = 0;
    };
    const calls: readonly ((rig: Rig) => Promise<unknown>)[] = [rig => rig.checkAsync(["2"]), rig => rig.readAsync(RepositoryEventKind.IssueOpened, null),
      rig => rig.readAsync(RepositoryEventKind.IssueOpened, place)];
    for (const [index, ask] of calls.entries()) {
      for (const [picks, name] of [[[3], null], [[], "monalisa"]] as const) {
        const [rig] = await rigOf(true, picks, name);
        await lowAsync(rig);
        await assert.rejects(ask(rig), t => t instanceof MethodFailureException && t.failure.message === reason, `${index} ${name}`);
        assert.deepEqual(rig.asked, []);
      }
      for (const [isUnread, picks] of [[false, []], [true, []]] as const) {
        const [sure] = await rigOf(isUnread, picks, null);
        await lowAsync(sure);
        if (index === 2)
          assert.deepEqual(await ask(sure), kept(place));
        else
          await assert.rejects(ask(sure), t => t instanceof GitHubRateLimitedException);
      }
    }
    const [late, accounts] = await rigOf(true, [], "octocat");
    late.answers.set("/collaborators/monalisa/permission", () => {
      late.remaining = 50;
      accounts.useUser("github.com", "octocat/hello-world", "monalisa");
      return { permission: "write" };
    });
    await assert.rejects(late.checkAsync(["2"]), t => t instanceof MethodFailureException && t.failure.message === reason);
  });

  it("waits for the kept sign-ins to be read, and rejects rather than answer signed out while the keyring doesn't answer or a window isn't there yet", async () => {
    const isRestoring = (error: unknown): boolean => error instanceof MethodFailureException && error.failure.code === "Unavailable" && error.failure.message.includes("can't be read yet");
    const gate = Promise.withResolvers<void>();
    const rig = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    const accounts = await rig.useKeptAsync(() => null, [], () => gate.promise);
    await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, null), isRestoring);
    await assert.rejects(rig.checkAsync(["2"]), isRestoring);
    assert.deepEqual(rig.asked, []);
    gate.resolve();
    await accounts.restored;
    assert.deepEqual((await rig.checkAsync(["2"])).writerIds, ["2"]);

    const soon = Promise.withResolvers<void>();
    const patient = new Rig({ "/user/2": user("monalisa"), "/collaborators/monalisa/permission": { permission: "write" } });
    await patient.useKeptAsync(() => null, [], () => soon.promise, 60_000);
    const answers = Promise.all([patient.readAsync(RepositoryEventKind.IssueOpened, null), patient.checkAsync(["2"])]);
    soon.resolve();
    const [read, check] = await answers;
    assert.deepEqual([read.accountId, check.writerIds], ["1", ["2"]]);

    const late = Promise.withResolvers<void>();
    const waiting = new Rig();
    await waiting.useKeptAsync(() => null, [], () => late.promise);
    const waited = waiting.events.waitForSignInsAsync(signal).then(() => waiting.readAsync(RepositoryEventKind.IssueOpened, null));
    await assert.rejects(waiting.readAsync(RepositoryEventKind.IssueOpened, null), isRestoring);
    late.resolve();
    assert.equal((await waited).accountId, "1");

    const unlisted = new Rig();
    await unlisted.useKeptAsync(() => null, [], t => t === "git-github.accounts" ? new Promise(() => undefined) : null);
    await assert.rejects(unlisted.readAsync(RepositoryEventKind.IssueOpened, null), isRestoring);
    await assert.rejects(unlisted.checkAsync(["2"]), isRestoring);

    const unconnected = new Rig();
    await unconnected.useKeptAsync(() => KeptSecrets.failure(SecretFailureReason.NotConnected));
    await assert.rejects(unconnected.readAsync(RepositoryEventKind.IssueOpened, null), isRestoring);
    await assert.rejects(unconnected.checkAsync(["2"]), isRestoring);
  });

  it("rejects, not as a request limit, when GitHub doesn't say whose account reads", async () => {
    const rig = new Rig();
    const place = await rig.startAsync(RepositoryEventKind.IssueOpened);
    rig.refusals.set("/user", () => FakeGitHub.json({}, 404, { "X-RateLimit-Remaining": "5000" }));
    const isUnsaid = (error: unknown): boolean => error instanceof MethodFailureException && !(error instanceof GitHubRateLimitedException) && error.failure.code === "Unavailable";

    for (const since of [null, place])
      await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, since), isUnsaid);
    await assert.rejects(rig.checkAsync(["2"]), isUnsaid);
  });

  it("takes only a confirmed person for one who can write: no bot, app or organization, no unknown type, nobody gone and nobody half named", async () => {
    const person = user("monalisa");
    const write = { permission: "admin" };
    const unnamed = { id: 2, login: "monalisa" };
    // What GitHub names in the event and for the id, what it answers about the right to write, and what a check does: true, false, or null for a rejection.
    const cases: readonly (readonly [string, unknown, unknown, boolean | null])[] = [
      ["a person", person, write, true], ["a bot", { ...person, type: "Bot" }, write, false], ["an organization", { ...person, type: "Organization" }, write, false],
      ["no type", unnamed, write, null], ["a null type", { ...unnamed, type: null }, write, null],
      ["a person whose right is a bot's", person, { ...write, user: { ...person, type: "Bot" } }, null], ["a right without a type", person, { ...write, user: unnamed }, null],
      ["a right of another id", person, { ...write, user: { ...person, id: 9 } }, null], ["a right of nobody", person, { ...write, user: null }, null],
      ["no right at all", person, undefined, false]];
    for (const [name, named, right, checked] of cases) {
      const rig = new Rig({ "/user/2": Object(named), ...right === undefined ? {} : { "/collaborators/monalisa/permission": Object(right) } });
      const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
      rig.answers.set("/issues", [{ ...item(1, null, at(1)), user: named }]);
      assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, start)).rows.map(t => [t.actorId, t.canWrite]), [["2", checked === true]], name);
      if (checked === null)
        await assert.rejects(rig.checkAsync(["2"]), t => t instanceof MethodFailureException && t.failure.code === "Unavailable", name);
      else
        assert.deepEqual((await rig.checkAsync(["2"])).writerIds, checked ? ["2"] : [], name);
    }
    for (const [name, answer] of [["another id", user("monalisa", 9)], ["no login", { id: 2, type: "User" }], ["no id", { login: "monalisa", type: "User" }]] as const) {
      const rig = new Rig({ "/user/2": answer, "/collaborators/monalisa/permission": { ...write, user: answer } });
      await assert.rejects(rig.checkAsync(["2"]), t => t instanceof MethodFailureException && t.failure.code === "Unavailable", name);
    }
    const gone = new Rig({ "/issues": [] });
    assert.deepEqual(await gone.checkAsync(["2"]), new HostActorsCheck(ActorsCheckState.Checked));
  });

  it("discards both a check and the events it read when the repository, the right to push or the chosen account changed after it asked who can write", async () => {
    const changes: readonly (readonly [string, (rig: Rig) => void])[] = [
      ["another repository", rig => rig.answers.set("", { ...shown, id: 43 })], ["no right to push", rig => rig.answers.set("", { id: 42, permissions: { push: false } })],
      ["no repository", rig => rig.answers.delete("")],
      ["another account", rig => rig.signIn.choose("github.com", "octocat/hello-world", new SignedInAccount(2, "hubot", "gho_hubot"))]];
    for (const [name, change] of changes) {
      const readyAsync = async (): Promise<readonly [Rig, string]> => {
        const rig = new Rig({ "/user/2": user("monalisa") });
        const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
        rig.answers.set("/issues", [item(1, "monalisa", at(1))]);
        rig.answers.set("/collaborators/monalisa/permission", () => {
          change(rig);
          return { permission: "admin" };
        });
        return [rig, start];
      };
      const [checking] = await readyAsync();
      await assert.rejects(checking.checkAsync(["2"]), t => t instanceof MethodFailureException && !(t instanceof GitHubRateLimitedException) && t.failure.code === "Unavailable", name);
      const [reading, start] = await readyAsync();
      assert.deepEqual(await reading.readAsync(RepositoryEventKind.IssueOpened, start), kept(start), name);
    }
  });

  it("rejects with the reason, in both calls, when the account gets one that can't be read, or leaves one behind, while GitHub is asked", async () => {
    const changes: readonly (readonly [string, (accounts: GitHubAccounts) => unknown])[] = [
      ["the folder's remote names the unread one", accounts => accounts.useUser("github.com", "octocat/hello-world", "hubot")],
      ["the readable one signs out", accounts => accounts.signOutAsync(1)]];
    const path = "/collaborators/monalisa/permission";
    const place = await new Rig().startAsync(RepositoryEventKind.IssueOpened);
    for (const [name, change] of changes) {
      for (const ask of [(rig: Rig): Promise<unknown> => rig.checkAsync(["2"]), (rig: Rig): Promise<unknown> => rig.readAsync(RepositoryEventKind.IssueOpened, place)]) {
        const rig = new Rig({ "/user/2": user("monalisa"), "/issues": [item(1, "monalisa", at(1))], [path]: { permission: "write" } });
        const accounts = await rig.useKeptAsync(t => t === "git-github.account2" ? KeptSecrets.failure(SecretFailureReason.Unprotected) : null);
        const late = new LateAnswer(path, 5000, rig.resetAt);
        rig.late = late;
        const asked = assert.rejects(ask(rig), t => t instanceof MethodFailureException && t.failure.code === "Unavailable" && t.failure.message.includes("couldn't be read"), name);
        await vi.waitUntil(() => rig.asked.includes(path));
        await change(accounts);
        late.release();
        await asked;
      }
    }
  });

  it("tells for each event by itself whether its person can write, in either order of one that names no type, or an old login, beside one that does", async () => {
    const person = user("monalisa");
    const pairs: readonly (readonly [string, Row, boolean])[] = [["no type", { id: 2, login: "monalisa" }, false], ["a bot", { ...person, type: "Bot" }, false],
      ["an old login", { ...person, login: "mona-before" }, true]];
    for (const [name, other, canWrite] of pairs) {
      for (const users of [[other, person], [person, other]]) {
        const rig = new Rig({ "/collaborators/monalisa/permission": { permission: "write" } });
        const start = await rig.startAsync(RepositoryEventKind.IssueOpened);
        rig.answers.set("/issues", users.map((t, index) => ({ ...item(index + 1, null, at(index + 1)), user: t })));

        assert.deepEqual((await rig.readAsync(RepositoryEventKind.IssueOpened, start)).rows.map(t => [t.number, t.actorId, t.canWrite]),
          users.map((t, index) => [index + 1, "2", t === person || canWrite]), name);
      }
    }
  });

  it("gives no place for a first read whose repository or account changed during it", async () => {
    for (const change of [(rig: Rig): unknown => rig.answers.set("", { ...shown, id: 43 }),
      (rig: Rig): unknown => rig.signIn.choose("github.com", "octocat/hello-world", new SignedInAccount(2, "hubot", "gho_hubot"))]) {
      const rig = new Rig({ "/issues": () => {
        change(rig);
        return [];
      } });
      await assert.rejects(rig.readAsync(RepositoryEventKind.IssueOpened, null), t => t instanceof MethodFailureException && !(t instanceof GitHubRateLimitedException));
    }
  });

  it("checks and answers the people it was given, whatever happens to their list meanwhile", async () => {
    const rig = new Rig({ "/user/2": user("monalisa"), "/user/3": user("stranger"), "/collaborators/monalisa/permission": { permission: "write" },
      "/collaborators/stranger/permission": { permission: "read" } });
    const ids = ["2", "3"];
    const check = rig.checkAsync(ids);
    ids.reverse();
    ids.push("77");

    assert.deepEqual((await check).writerIds, ["2"]);
    assert.equal(rig.asked.includes("/user/77"), false);
  });

  it("answers a check signed out when the account signs out during it", async () => {
    const rig = new Rig({ "/user/2": () => {
      rig.signIn.answer("token", null);
      return user("monalisa");
    }, "/collaborators/monalisa/permission": { permission: "write" } });

    assert.deepEqual(await rig.checkAsync(["2"]), new HostActorsCheck(ActorsCheckState.SignedOut));
  });

  it("refuses a check of nobody, of over 40 people, of one twice and of what is no id, without asking GitHub", async () => {
    const rig = new Rig();
    for (const ids of [[], count(41).map(String), ["2", "2"], ["monalisa"], ["0"], ["-2"], ["2/../3"], [""], ["9".repeat(16)]])
      await assert.rejects(rig.checkAsync(ids), t => t instanceof MethodFailureException && t.failure.code === "InvalidParams");

    assert.deepEqual(rig.asked, []);
  });

  it("rejects a check it can't finish: when a login changes hands, when GitHub fails or refuses, and while the request limit is low", async () => {
    const answers = { "/user/2": user("monalisa"), "/user/3": user("stranger"), "/collaborators/monalisa/permission": { permission: "write" }, "/collaborators/stranger/permission": { permission: "write" } };
    const taken = new Rig({ ...answers, "/collaborators/monalisa/permission": { permission: "admin", user: user("monalisa", 77) } });
    await assert.rejects(taken.checkAsync(["2", "3"]), t => t instanceof MethodFailureException && t.failure.code === "Unavailable");
    for (const path of ["", "/user", "/user/2", "/collaborators/stranger/permission"]) {
      const failing = new Rig(answers);
      failing.refusals.set(path, () => FakeGitHub.json({}, 500));
      await assert.rejects(failing.checkAsync(["2", "3"]), MethodFailureException, path);
      const refused = new Rig(answers);
      refused.refusals.set(path, () => FakeGitHub.json({ message: "Bad credentials" }, 401));
      await assert.rejects(refused.checkAsync(["2", "3"]), MethodFailureException, path);
      assert.deepEqual(refused.signIn.refused, ["gho_token"]);
      const low = new Rig(answers);
      const until = low.resetAt * 1000;
      low.refusals.set(path, () => {
        low.remaining = 50;
        const answer: unknown = path === "" ? shown : path === "/user" ? user("octocat") : path === "/user/2" ? user("monalisa") : { permission: "write", user: user("stranger") };
        return FakeGitHub.json(answer, 200, { "X-RateLimit-Remaining": "50", "X-RateLimit-Reset": String(low.resetAt) });
      });
      const check = low.checkAsync(["3", ...count(20, 1001).map(String), "2"]);
      await assert.rejects(check, t => t instanceof GitHubRateLimitedException && t.until === until, path);
    }
  });

  it("rejects a check with its reason when it's withdrawn before it starts and while it runs", async () => {
    const reason = new Error("Withdrawn.");
    const stop = new AbortController();
    const rig = new Rig({ "/user/2": () => {
      stop.abort(reason);
      return user("monalisa");
    } });
    await assert.rejects(rig.checkAsync(["2"], "42", "1", AbortSignal.abort(reason)), reason);
    assert.deepEqual(rig.asked, []);
    await assert.rejects(rig.checkAsync(["2"], "42", "1", stop.signal), reason);
  });
});
