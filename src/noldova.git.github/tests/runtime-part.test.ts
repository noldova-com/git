/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FailureCode, SecretFailureReason, ShellClients } from "@noldova/desktop.protocol";
import { ClientClosure, MethodFailureException, RequestContext, ToolFailure, ToolFailureCode } from "@noldova/desktop.runtime";
import { GitHubAccessGrant, GitHubAccessQuery, GitHubAccessRefusal } from "@noldova/git.github.protocol";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { AccountQuery, AuthorQuery, BranchPullRequest, BranchQuery, CheckState, CommitQuery, DeviceCode, FolderQuery, HostAccount, HostAccountEntry,
  HostAccountList, HostActivityReference, HostBranch, HostComment, HostCommit, HostCommitComments, HostItem, HostItemList, HostPerson, HostPullRequestBatch, HostPullRequestBatchEntry,
  HostPullRequestCommitIds, HostPullRequestHeads, HostPullRequestList, HostPullRequestThreads, HostReference, HostRepositoryList, HostRepositoryOrigin, HostReviewRequestList,
  HostReferenceList, HostRun, HostRunDetail, HostSignIn, HostStepLog, HostThread, PullRequestAction, PullRequestActionRequest, PullRequestActions, PullRequestBatchQuery, PullRequestDraft, PullRequestFollow, PullRequestHeadsQuery, PullRequestReadFailure, ReferenceKind,
  RepositoryAccount, RepositoryBranch, RepositoryListQuery, RepositoryQuery, RepositorySearch, RunAction, RunActionRequest, SignInFailure, StepLogQuery, ThreadStatus } from "@noldova/git.hosting.protocol";
import { afterEach, describe, it, vi } from "vitest";

import { RuntimePart } from "../src/api/index.ts";
import { KeptSignIn } from "../src/models/kept-sign-in.ts";
import { GitHubAccess } from "../src/services/github-access.ts";
import { GitHubReferenceReader } from "../src/services/github-reference-reader.ts";
import { FakeEvents } from "./fixtures/fake-events.fixture.ts";
import { FakeGitHub, KeptSecrets, linesOf } from "./fixtures/fake-github.fixture.ts";
import { FakeRepositories, statusOf } from "./fixtures/fake-tools.fixture.ts";
import { MockClock } from "./fixtures/mock-clock.fixture.ts";
import { RuntimeContext } from "./fixtures/runtime-context.fixture.ts";

const grant = { device_code: "3584d83530557fdd1f46af8289938c8ef79f9dc5", user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 };
const account: HostAccount = new HostAccount("octocat", "The Octocat", null, ["repo"]);
const avatarUrl: string = "https://avatars.githubusercontent.com/u/583231";
const runReference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "30433642");
const commitReference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, "6dcb09b");
const branchReference: HostActivityReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch, "main");

class Caller {
  public readonly client: string;
  public readonly window: number | null;

  public constructor(client: string, window: number | null) {
    this.client = client;
    this.window = window;
  }
}

class Calls {
  public static async callAsync(context: RuntimeContext, name: string, payload: JsonValue = null, client: string = "git-github",
    window: number | null = null): Promise<JsonValue> {
    const handler = context.methods.get(name);
    assert.ok(!Object.isUndefined(handler), `${name} isn't registered.`);
    return handler.handleAsync(new RequestContext(client, payload, new AbortController().signal, 1, window));
  }

  public static failureOf(error: unknown): readonly string[] | null {
    return error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null;
  }
}

describe("RuntimePart", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("starts and stops while the system's keyring never answers, says that the kept sign-in waits for it, and starts no sign-in over it", async () => {
    const github = new FakeGitHub();
    vi.stubGlobal("fetch", github.fetch);
    const part: RuntimePart = new RuntimePart();
    const context: RuntimeContext = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    context.secrets.holdRead();

    await context.activateAsync(part);
    const session = context.tools.openSession("chat-1", {});
    const outcome = await session.callAsync("git_github_read", { owner: "octocat", repository: "hello-world", number: 1 });
    const answers = [await Calls.callAsync(context, "git-github.readSignIn"), await Calls.callAsync(context, "git-github.startSignIn"),
      await Calls.callAsync(context, "git-github.readAccounts")];
    await part.deactivateAsync();

    const restoring = HostSignIn.restoring().toJson();
    assert.deepEqual(outcome instanceof ToolFailure ? [outcome.code, outcome.moduleCode] : null, [ToolFailureCode.Unavailable, "git-github.restoring"]);
    assert.deepEqual(answers, [restoring, restoring, { accounts: [{ id: 1, signIn: restoring }] }]);
    assert.deepEqual([part.isActive, github.requests.length, context.secrets.values.has("git-github.signIn")], [false, 0, true]);
  });

  it("tells an agent that the keyring hasn't answered when only a second account is kept", async () => {
    vi.stubGlobal("fetch", new FakeGitHub().fetch);
    const part: RuntimePart = new RuntimePart();
    const context: RuntimeContext = new RuntimeContext();
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "octocat" }], picks: [] }));
    context.secrets.holdKeptReads();

    await context.activateAsync(part);
    const outcome = await context.tools.openSession("chat-1", {}).callAsync("git_github_read", { owner: "octocat", repository: "hello-world", number: 1 });
    const listed = await Calls.callAsync(context, "git-github.readAccounts");
    await part.deactivateAsync();

    assert.deepEqual(outcome instanceof ToolFailure ? [outcome.code, outcome.moduleCode] : null, [ToolFailureCode.Unavailable, "git-github.restoring"]);
    assert.deepEqual(listed, { accounts: [{ id: 1, signIn: HostSignIn.restoring().toJson() }] });
  });

  it("is active from its activation until its deactivation", async () => {
    const part: RuntimePart = new RuntimePart();
    const context: RuntimeContext = new RuntimeContext();

    const states: boolean[] = [part.isActive];
    await context.activateAsync(part);
    states.push(part.isActive);
    await part.deactivateAsync();
    states.push(part.isActive);

    assert.deepEqual(states, [false, true, false]);
  });

  it("offers its agent tools while active and withdraws them on deactivation", async () => {
    const part: RuntimePart = new RuntimePart();
    const context: RuntimeContext = new RuntimeContext();

    await context.activateAsync(part);
    const session = context.tools.openSession("chat-1", {});
    const offered: readonly string[] = session.listTools().map(t => t.name);
    await part.deactivateAsync();

    assert.deepEqual([offered, session.listTools().map(t => t.name)], [["git_github_read", "git_github_pr_checks", "git_github_pr_create"], []]);
  });

  it("reads the bound folder through the Git module's git.repositories at call time, and fails as Unavailable while it can't reach it", async () => {
    const part: RuntimePart = new RuntimePart();
    const context: RuntimeContext = new RuntimeContext();
    const repositories: FakeRepositories = new FakeRepositories();

    await context.activateAsync(part);
    const session = context.tools.openSession("chat-1", { "git.folder": "/home/monalisa/hello-world" });
    const unreachable = await session.callAsync("git_github_pr_checks", {});
    context.services.set("git.repositories", repositories);
    const reached = await session.callAsync("git_github_pr_checks", {});
    await part.deactivateAsync();

    assert.deepEqual([unreachable, reached].map(t => t instanceof ToolFailure ? [t.code, t.moduleCode] : null),
      [[ToolFailureCode.Unavailable, "git-github.gitUnavailable"], [ToolFailureCode.Unavailable, "git-github.signedOut"]]);
    assert.deepEqual(repositories.folders, ["/home/monalisa/hello-world"]);
  });

  it("follows a window's pull requests, tells that window what is live and what changed, and stops when the window closes and on deactivation", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeEvents();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => url.includes("event-subscriptions") ? github.fetch(url, init) : Promise.reject(new TypeError("fetch failed")));
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify(new KeptSignIn("gho_token", new HostAccount("octocat", null, null, ["repo"])).toJson()));
    const reference = new HostReference("git-github", "octocat", "hello-world", 1);
    const follow = new PullRequestFollow("panel", [reference]).toJson();

    await context.activateAsync(part);
    const first = await Calls.callAsync(context, "git-github.followPullRequests", follow, ShellClients.mainProcess, 7);
    await vi.advanceTimersByTimeAsync(10_000);
    const second = await Calls.callAsync(context, "git-github.followPullRequests", follow, ShellClients.mainProcess, 7);
    const refused = await Calls.callAsync(context, "git-github.followPullRequests", follow).catch(Calls.failureOf);
    const events = ["git-github.livePullRequestsChanged", "git-github.pullRequestsChanged"].map(t => context.events.get(t));
    await context.fake.raiseClientClosedAsync(new ClientClosure(1, 7));
    await vi.advanceTimersByTimeAsync(0);
    const open: number = github.streams.size;
    await part.deactivateAsync();
    await vi.advanceTimersByTimeAsync(0);

    const list = { references: [reference.toJson()] };
    assert.deepEqual([first, second, events], [{ references: [] }, list, [[list], [list]]]);
    assert.deepEqual(context.sent.filter(t => t.name.includes("ullRequests")).map(t => [t.name, t.connection, t.window]), [["git-github.livePullRequestsChanged", 1, 7], ["git-github.pullRequestsChanged", 1, 7]]);
    assert.deepEqual(refused, [FailureCode.Unauthorized, "Only a window can follow pull requests."]);
    assert.deepEqual([open, github.streams.size], [1, 0]);
  });

  it("serves the sign-in through its methods and publishes each change on its event, asking GitHub with the global fetch", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(grant));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();

    await context.activateAsync(part);
    const answers = [await Calls.callAsync(context, "git-github.readSignIn"), await Calls.callAsync(context, "git-github.startSignIn"),
      await Calls.callAsync(context, "git-github.cancelSignIn"), await Calls.callAsync(context, "git-github.signOut")];
    await part.deactivateAsync();

    const waiting = HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://github.com/login/device", 1_800_000_900_000)).toJson();
    assert.deepEqual([...context.methods.keys()], ["git-github.readSignIn", "git-github.startSignIn", "git-github.cancelSignIn", "git-github.signOut",
      "git-github.readReference", "git-github.readRun", "git-github.readRunDetail", "git-github.readStepLog", "git-github.changeRun", "git-github.readPullRequestActions",
      "git-github.changePullRequest", "git-github.readCommit", "git-github.readBranch", "git-github.readBranchPullRequest", "git-github.readAuthorAvatar",
      "git-github.readPullRequests", "git-github.readPullRequestHeads", "git-github.readPullRequestCommitIds",
      "git-github.readRepositoryOrigin", "git-github.readPullRequestBatch", "git-github.readReferences", "git-github.readRepositories",
      "git-github.searchRepositories", "git-github.readReviewRequests", "git-github.readCommitComments", "git-github.readPullRequest", "git-github.readPullRequestThreads", "git-github.readCommitPullRequest",
      "git-github.createPullRequest", "git-github.followPullRequests", "git-github.readAccounts", "git-github.addAccount", "git-github.readRepositoryAccount", "git-github.pickAccount",
      "git-github.useFolder", "git-github.signInWithToken"]);
    assert.deepEqual(answers, [HostSignIn.signedOut().toJson(), waiting, HostSignIn.signedOut().toJson(), HostSignIn.signedOut().toJson()]);
    assert.deepEqual([context.events.get("git-github.signInChanged"), github.urls()], [[HostSignIn.signedOut().toJson(), waiting, HostSignIn.signedOut().toJson()],
      ["https://github.com/login/device/code"]]);
  });

  it("serves every account: lists them, acts on one by its id, adds one, and picks the one a repository is read with, publishing each change", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "hubot", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const hubot = new HostAccount("hubot", null, null, ["repo"]);
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: hubot.toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    const repository = { host: "github.com", path: "octocat/hello-world" };

    await context.activateAsync(part);
    await github.askedAsync(2);
    github.answer(FakeGitHub.json(grant));
    const listed = await Calls.callAsync(context, "git-github.readAccounts");
    const second = await Calls.callAsync(context, "git-github.readSignIn", { account: 2 });
    const toldBefore = context.events.get("git-github.accountsChanged")?.length ?? 0;
    const picked = await Calls.callAsync(context, "git-github.pickAccount", { ...repository, account: 2 });
    const toldOfPick = context.events.get("git-github.accountsChanged")?.slice(toldBefore);
    const read = await Calls.callAsync(context, "git-github.readRepositoryAccount", repository);
    const added = await Calls.callAsync(context, "git-github.addAccount");
    const cancelled = await Calls.callAsync(context, "git-github.cancelSignIn", { account: 3 });
    const signedOut = await Calls.callAsync(context, "git-github.signOut", { account: 2 });
    const failures = await Promise.all([Calls.callAsync(context, "git-github.readSignIn", { account: 9 }), Calls.callAsync(context, "git-github.readSignIn", { account: 0 }),
      Calls.callAsync(context, "git-github.readRepositoryAccount", { host: "github.com" })].map(t => t.then(() => null, Calls.failureOf)));
    const events = context.events.get("git-github.accountsChanged") ?? [];
    await part.deactivateAsync();

    assert.deepEqual([HostAccountList.fromJson(listed).accounts.map(t => t.id), second, picked, read],
      [[1, 2], HostSignIn.signedIn(hubot).toJson(), { account: 2 }, { account: 2 }]);
    assert.deepEqual(toldOfPick, [listed]);
    assert.deepEqual([HostAccountEntry.fromJson(added).id, cancelled, signedOut, failures.map(t => t?.[0])],
      [3, HostSignIn.signedOut().toJson(), HostSignIn.signedOut().toJson(), [FailureCode.NotFound, FailureCode.InvalidParams, FailureCode.InvalidParams]]);
    assert.deepEqual(events.at(-1), { accounts: [{ id: 1, signIn: HostSignIn.signedIn(new HostAccount("octocat", null, null, ["repo"])).toJson() }] });
    assert.equal(context.events.get("git-github.signInChanged")?.every(t => HostSignIn.fromJson(t).account?.login !== "hubot"), true);
  });

  it("publishes the accounts with why they aren't kept once their index can't be", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify(new KeptSignIn("gho_token", new HostAccount("octocat", null, null, ["repo"])).toJson()));
    await context.activateAsync(part);
    await github.askedAsync(1);
    context.secrets.saveFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);

    await Calls.callAsync(context, "git-github.pickAccount", { host: "github.com", path: "octocat/hello-world", account: 1 });
    await vi.waitFor(() => assert.equal(HostAccountList.fromJson(context.events.get("git-github.accountsChanged")?.at(-1)).notKept, "The secret call failed."));
    const read = HostAccountList.fromJson(await Calls.callAsync(context, "git-github.readAccounts")).notKept;
    await part.deactivateAsync();

    assert.equal(read, "The secret call failed.");
  });

  it("reads a window's folder's remote, choosing the account its user name names and saying so, and answers no account for a remote off a host and path", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "hubot", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const repositories = new FakeRepositories();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: new HostAccount("hubot", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    repositories.users.set("origin", "hubot");
    repositories.remotes.set("local", new GitRemote("local", null, "srv/hello-world.git", RemoteTransport.File));
    repositories.remotes.set("bare", new GitRemote("bare", "github.com", null, RemoteTransport.Https));
    const folder = { folder: "/home/monalisa/hello-world", remote: "origin" };
    const useAsync = (payload: JsonValue, client: string = ShellClients.mainProcess, window: number | null = 1): Promise<JsonValue> =>
      Calls.callAsync(context, "git-github.useFolder", payload, client, window);

    await context.activateAsync(part);
    await github.askedAsync(2);
    const missing = await useAsync(folder).then(() => null, Calls.failureOf);
    context.services.set("git.repositories", repositories);
    const refused = await Promise.all([useAsync(folder, "git-github"), useAsync(folder, ShellClients.mainProcess, null), useAsync({ folder: "/home/monalisa/hello-world" })]
      .map(t => t.then(() => null, Calls.failureOf)));
    const used = await useAsync(folder);
    const read = await Calls.callAsync(context, "git-github.readRepositoryAccount", { host: "github.com", path: "octocat/hello-world" });
    const offHost = await Promise.all([useAsync({ ...folder, remote: "local" }), useAsync({ ...folder, remote: "bare" })]);
    repositories.users.clear();
    github.answer(FakeGitHub.json({ full_name: "octocat/hello-world" }));
    const forgotten = await useAsync(folder);
    repositories.answer = statusOf("fix-bug", null, null);
    offHost.push(await useAsync(folder));
    await part.deactivateAsync();

    assert.deepEqual([missing, refused.map(t => t?.[0])], [[FailureCode.Unavailable, "The Git module isn't active, so the folder's remote can't be read."],
      [FailureCode.Unauthorized, FailureCode.Unauthorized, FailureCode.InvalidParams]]);
    assert.deepEqual([used, read, offHost, forgotten], [{ account: 2, isNamedByRemote: true }, { account: 2, isNamedByRemote: true },
      [{ account: null }, { account: null }, { account: null }], { account: 1 }]);
    assert.deepEqual(repositories.userReads, [["/home/monalisa/hello-world", "origin"], ["/home/monalisa/hello-world", "origin"]]);
  });

  it("follows a pull request with the account picked for its repository, and with the one its checkout's remote names, as soon as each is chosen", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeEvents();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => url.includes("event-subscriptions") ? github.fetch(url, init) : Promise.reject(new TypeError("fetch failed")));
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const repositories = new FakeRepositories();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: new HostAccount("hubot", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    context.services.set("git.repositories", repositories);
    repositories.users.set("origin", "octocat");
    const follow = new PullRequestFollow("panel", [new HostReference("git-github", "octocat", "hello-world", 1)]).toJson();
    const used: string[][] = [];
    const settleAsync = async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(0);
      used.push([...github.tokens].map(String));
      github.tokens.clear();
    };

    await context.activateAsync(part);
    await Calls.callAsync(context, "git-github.followPullRequests", follow, ShellClients.mainProcess, 7);
    await settleAsync();
    await Calls.callAsync(context, "git-github.pickAccount", { host: "github.com", path: "octocat/hello-world", account: 2 });
    await settleAsync();
    await Calls.callAsync(context, "git-github.useFolder", new FolderQuery("/home/monalisa/hello-world", "origin").toJson(), ShellClients.mainProcess, 7);
    await settleAsync();
    await part.deactivateAsync();

    assert.deepEqual(used, [["Bearer gho_octocat"], ["Bearer gho_hubot"], ["Bearer gho_octocat"]]);
  });

  it("connects a GitHub Enterprise account with a window's token, answers a second connect of it as already kept, and refuses a request that isn't "
    + "a window's or that misses a field", async () => {
    const github = new FakeGitHub();
    const mona = (): Response => FakeGitHub.json({ login: "monalisa", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" });
    github.answer(mona(), mona());
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const connect = { host: "ghe.example.com", token: "ghp_monalisa" };

    await context.activateAsync(part);
    const refused = await Promise.all([Calls.callAsync(context, "git-github.signInWithToken", connect, "git-github"),
      Calls.callAsync(context, "git-github.signInWithToken", { host: "ghe.example.com" }, ShellClients.mainProcess, 1)].map(t => t.then(() => null, Calls.failureOf)));
    const connected = await Calls.callAsync(context, "git-github.signInWithToken", connect, ShellClients.mainProcess, 1);
    const again = await Calls.callAsync(context, "git-github.signInWithToken", { host: "ghe.example.com", token: "ghp_again" }, ShellClients.mainProcess, 1);
    await part.deactivateAsync();

    assert.deepEqual(refused.map(t => t?.[0]), [FailureCode.Unauthorized, FailureCode.InvalidParams]);
    assert.deepEqual([refused[0]?.[1], connected, github.urls().at(-1)], ["Only a window can sign in with a token.",
      { id: 2, signIn: HostSignIn.signedIn(new HostAccount("monalisa", null, null, ["repo"])).toJson(), place: "ghe.example.com" },
      "https://ghe.example.com/api/v3/user"]);
    assert.deepEqual(again, { id: 3, signIn: HostSignIn.signedOut(SignInFailure.AlreadyKept).toJson(), place: "ghe.example.com" });
  });

  it("passes on a failure to reach the Git module that isn't its absence", async () => {
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const unexpected = new RangeError("Unexpected.");

    await context.activateAsync(part);
    context.fake.answer("getService", () => {
      throw unexpected;
    });
    const outcome = await Calls.callAsync(context, "git-github.useFolder", { folder: "/home/monalisa/hello-world", remote: "origin" }, ShellClients.mainProcess, 1)
      .then(() => null, (error: unknown) => error);
    await part.deactivateAsync();

    assert.equal(outcome, unexpected);
  });

  it("restores the kept sign-in on activation and stops following the app's windows on deactivation", async () => {
    const github = new FakeGitHub();
    const release = github.hold();
    vi.stubGlobal("fetch", github.fetch);
    const kept = new RuntimePart();
    const keptContext = new RuntimeContext();
    keptContext.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const waiting = new RuntimePart();
    const waitingContext = new RuntimeContext();
    waitingContext.secrets.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);

    await keptContext.activateAsync(kept);
    const restored = await Calls.callAsync(keptContext, "git-github.readSignIn");
    await kept.deactivateAsync();
    release(FakeGitHub.json({ message: "Bad credentials" }, 401));
    await waitingContext.activateAsync(waiting);
    const following = waitingContext.fake.appWindows.activeCallsOf("onChanged").length;
    await waiting.deactivateAsync();

    assert.deepEqual([restored, keptContext.secrets.values.has("git-github.signIn")], [HostSignIn.signedIn(account).toJson(), true]);
    assert.deepEqual([following, waitingContext.fake.appWindows.activeCallsOf("onChanged").length], [2, 0]);
  });

  it("publishes git-github.access, which answers the held token with its login while signed in and why not otherwise, never logging the token", async () => {
    const github = new FakeGitHub();
    const release = github.hold();
    vi.stubGlobal("fetch", github.fetch);
    const signedIn = new RuntimeContext();
    signedIn.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const signedOut = new RuntimeContext();
    const parts = [new RuntimePart(), new RuntimePart()];

    await parts[0]?.activateAsync(signedIn.fake);
    await parts[1]?.activateAsync(signedOut.fake);
    const answers = await Promise.all([signedIn, signedOut].map(t => {
      const access = t.published("git-github.access");
      assert.ok(access instanceof GitHubAccess);
      return access.accessAsync(new AbortController().signal);
    }));
    for (const part of parts)
      await part.deactivateAsync();
    release(FakeGitHub.json({ message: "Bad credentials" }, 401));

    assert.deepEqual(answers, [new GitHubAccessGrant("gho_token", "octocat"), new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.")]);
    assert.deepEqual([...signedIn.publishedNames(), ...signedOut.publishedNames()], ["git-github.access", "git-github.references", "git-github.repositoryEvents",
      "git-github.access", "git-github.references", "git-github.repositoryEvents"]);
    assert.ok([...linesOf(signedIn.fake.log), ...linesOf(signedOut.fake.log)].every(t => !t.includes("gho_token")));
  });

  it("publishes git-github.references, which reads an issue with the repository's account and sends nothing for a host without one", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await github.askedAsync(1);
    const references = context.published("git-github.references");
    assert.ok(references instanceof GitHubReferenceReader);
    github.answer(FakeGitHub.json({ message: "Not Found" }, 404));
    const missing = await references.readAsync("github.com", "octocat/hello-world", 7, new AbortController().signal);
    const asked = github.requests.length;
    const elsewhere: unknown = await references.readAsync("github.example.com", "octocat/hello-world", 7, new AbortController().signal)
      .then(() => null, (error: unknown) => error);
    await part.deactivateAsync();

    assert.ok(elsewhere instanceof MethodFailureException);
    assert.deepEqual([missing, asked, github.requests.length], [null, 2, 2]);
  });

  it("lets git-github.access read a folder's remote through the Git module, so its user name chooses the account on the first call", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "hubot", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const repositories = new FakeRepositories();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: new HostAccount("hubot", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    repositories.users.set("origin", "hubot");
    context.services.set("git.repositories", repositories);

    await context.activateAsync(part);
    await github.askedAsync(2);
    const access = context.published("git-github.access");
    assert.ok(access instanceof GitHubAccess);
    const answer = await access.accessForAsync(new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/monalisa/hello-world"), new AbortController().signal);
    await part.deactivateAsync();

    assert.deepEqual([answer, repositories.userReads], [new GitHubAccessGrant("gho_hubot", "hubot"), [["/home/monalisa/hello-world", "origin"]]]);
  });

  it("keeps the window's remote user name for its reads when another module's call names another checkout whose remote names another login or none", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "hubot", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const repositories = new FakeRepositories();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: new HostAccount("hubot", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    repositories.users.set("origin", "hubot");
    repositories.users.set("upstream", "octocat");
    repositories.remotes.set("upstream", new GitRemote("upstream", "github.com", "octocat/hello-world.git", RemoteTransport.Https));
    context.services.set("git.repositories", repositories);
    const repository = new RepositoryQuery("github.com", "octocat/hello-world").toJson();
    const other = new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/monalisa/other", "upstream");

    await context.activateAsync(part);
    await github.askedAsync(2);
    const access = context.published("git-github.access");
    assert.ok(access instanceof GitHubAccess);
    await Calls.callAsync(context, "git-github.useFolder", new FolderQuery("/home/monalisa/hello-world", "origin").toJson(), ShellClients.mainProcess, 1);
    const replacing = await access.accessForAsync(other, new AbortController().signal);
    const afterReplace = await Calls.callAsync(context, "git-github.readRepositoryAccount", repository);
    repositories.users.delete("upstream");
    github.answer(FakeGitHub.json({ full_name: "octocat/hello-world" }));
    const clearing = await access.accessForAsync(other, new AbortController().signal);
    const afterClear = await Calls.callAsync(context, "git-github.readRepositoryAccount", repository);
    await part.deactivateAsync();

    assert.deepEqual([replacing, clearing], [new GitHubAccessGrant("gho_octocat", "octocat"), new GitHubAccessGrant("gho_octocat", "octocat")]);
    assert.deepEqual([afterReplace, afterClear], [new RepositoryAccount(2, undefined, true).toJson(), new RepositoryAccount(2, undefined, true).toJson()]);
  });

  it("keeps the window's remote user name for its reads when an agent tool runs on another checkout whose origin names another login or none", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "hubot", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const repositories = new FakeRepositories();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.account2", JSON.stringify({ token: "gho_hubot", account: new HostAccount("hubot", null, null, ["repo"]).toJson() }));
    context.secrets.values.set("git-github.accounts", JSON.stringify({ accounts: [{ id: 2, host: "github.com", login: "hubot" }], picks: [] }));
    repositories.users.set("origin", "hubot");
    context.services.set("git.repositories", repositories);
    const repository = new RepositoryQuery("github.com", "octocat/hello-world").toJson();

    await context.activateAsync(part);
    await github.askedAsync(2);
    await Calls.callAsync(context, "git-github.useFolder", new FolderQuery("/home/monalisa/hello-world", "origin").toJson(), ShellClients.mainProcess, 1);
    const session = context.tools.openSession("chat-1", { "git.folder": "/home/monalisa/other" });
    repositories.users.set("origin", "octocat");
    github.answer(FakeGitHub.json([]));
    const replacing = await session.callAsync("git_github_pr_checks", {});
    const afterReplace = await Calls.callAsync(context, "git-github.readRepositoryAccount", repository);
    repositories.users.delete("origin");
    github.answer(FakeGitHub.json({ full_name: "octocat/hello-world" }));
    const clearing = await session.callAsync("git_github_pr_checks", {});
    const afterClear = await Calls.callAsync(context, "git-github.readRepositoryAccount", repository);
    await part.deactivateAsync();

    assert.deepEqual([replacing, clearing].map(t => t instanceof ToolFailure ? t.moduleCode : null), [null, null]);
    assert.deepEqual(github.requests.slice(2).map(t => [t.url, t.header("Authorization")]), [
      ["https://api.github.com/repos/octocat/hello-world/pulls?head=octocat%3Afix-bug&state=all&per_page=1", "Bearer gho_octocat"],
      ["https://api.github.com/repos/octocat/hello-world", "Bearer gho_octocat"]]);
    assert.deepEqual([afterReplace, afterClear], [new RepositoryAccount(2, undefined, true).toJson(), new RepositoryAccount(2, undefined, true).toJson()]);
  });

  it("serves the reads through its methods, signed out as no answer, and refuses a request that isn't the protocol's as InvalidParams", async () => {
    const github = new FakeGitHub();
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();

    await context.activateAsync(part);
    const answers = [await Calls.callAsync(context, "git-github.readReference", new HostReference("git-github", "octocat", "hello-world", 1).toJson()),
      await Calls.callAsync(context, "git-github.readRun", runReference.toJson()),
      await Calls.callAsync(context, "git-github.readRunDetail", runReference.toJson()),
      await Calls.callAsync(context, "git-github.readStepLog", new StepLogQuery(runReference, "8", 4).toJson()),
      await Calls.callAsync(context, "git-github.readCommit", commitReference.toJson()),
      await Calls.callAsync(context, "git-github.readBranch", branchReference.toJson()),
      await Calls.callAsync(context, "git-github.readBranchPullRequest", new BranchQuery("github.com", "octocat/hello-world", "fix-bug", null).toJson()),
      await Calls.callAsync(context, "git-github.readAuthorAvatar", new AuthorQuery("github.com", "octocat/hello-world", "kim@example.com", "6dcb09b5b57875f334f61aebed695e2e4193db5e").toJson()),
      await Calls.callAsync(context, "git-github.readPullRequests", new RepositoryQuery("github.com", "octocat/hello-world").toJson()),
      await Calls.callAsync(context, "git-github.readPullRequestHeads", new PullRequestHeadsQuery("github.com", "octocat/hello-world").toJson()),
      await Calls.callAsync(context, "git-github.readPullRequestCommitIds", new HostReference("git-github", "octocat", "hello-world", 1).toJson()),
      await Calls.callAsync(context, "git-github.readRepositoryOrigin", new RepositoryQuery("github.com", "octocat/hello-world").toJson()),
      await Calls.callAsync(context, "git-github.readPullRequestBatch", new PullRequestBatchQuery(
        [new HostReference("git-github", "octocat", "hello-world", 1)], [new RepositoryBranch("github.com", "octocat/hello-world", "fix-bug")]).toJson()),
      await Calls.callAsync(context, "git-github.readReferences", new HostReferenceList([new HostReference("git-github", "octocat", "hello-world", 1)]).toJson()),
      await Calls.callAsync(context, "git-github.readReviewRequests", new RepositoryQuery("github.com", "octocat/hello-world").toJson()),
      await Calls.callAsync(context, "git-github.readRepositories", new AccountQuery(1).toJson()),
      await Calls.callAsync(context, "git-github.readRepositories", new RepositoryListQuery(9, true).toJson()),
      await Calls.callAsync(context, "git-github.searchRepositories", new RepositorySearch(1, "hello").toJson()),
      await Calls.callAsync(context, "git-github.readCommitComments", new CommitQuery("github.com", "octocat/hello-world", "6dcb09b5b57875f334f61aebed695e2e4193db5e").toJson()),
      await Calls.callAsync(context, "git-github.readPullRequest", new HostReference("git-github", "octocat", "hello-world", 1).toJson()),
      await Calls.callAsync(context, "git-github.readPullRequestThreads", new HostReference("git-github", "octocat", "hello-world", 1).toJson()),
      await Calls.callAsync(context, "git-github.readCommitPullRequest", new CommitQuery("github.com", "octocat/hello-world", "6dcb09b5b57875f334f61aebed695e2e4193db5e").toJson())];
    const refusals = [await Calls.callAsync(context, "git-github.readReference", null).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readRun", { host: "git-github" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readRunDetail", { host: "git-github" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readStepLog", { run: runReference.toJson(), job: "8/9", step: 4 }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readCommit", new HostReference("git-github", "octocat", "hello-world", 1).toJson())
        .then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readBranch", { host: "git-github" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readBranchPullRequest", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readAuthorAvatar", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequests", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequestHeads", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequestCommitIds", { number: 1 }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readRepositoryOrigin", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequestBatch", { references: [] }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readReferences", { items: [] }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readReviewRequests", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readRepositories", { account: 0 }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.searchRepositories", { account: 1, text: " " }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readCommitComments", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequest", null).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readPullRequestThreads", { number: 1 }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readCommitPullRequest", { host: "github.com" }).then(() => null, Calls.failureOf),
      await Calls.callAsync(context, "git-github.readReference", { ...new HostReference("git-github", "octocat", "hello-world", 1).toJson(), title: "x" })
        .then(() => null, Calls.failureOf)];
    await part.deactivateAsync();

    const signedOutEntry = HostPullRequestBatchEntry.failed(PullRequestReadFailure.SignedOut);
    assert.deepEqual([answers, github.requests.length], [[null, null, null, null, null, null, new BranchPullRequest(null, []).toJson(), { avatar: null },
      HostPullRequestList.signedOut().toJson(), HostPullRequestHeads.signedOut().toJson(), HostPullRequestCommitIds.unknown().toJson(),
      HostRepositoryOrigin.unknown().toJson(), new HostPullRequestBatch([signedOutEntry], [signedOutEntry]).toJson(), new HostItemList([]).toJson(),
      HostReviewRequestList.signedOut().toJson(), HostRepositoryList.signedOut().toJson(), HostRepositoryList.signedOut().toJson(), HostRepositoryList.signedOut().toJson(), HostCommitComments.none().toJson(), null, new HostPullRequestThreads([], false).toJson(), new BranchPullRequest(null, []).toJson()], 0]);
    assert.deepEqual(refusals.map(t => t?.[0]), Array.from({ length: 22 }, () => FailureCode.InvalidParams));
  });

  it("rethrows an error other than a malformed payload while it reads a request, rather than refusing it as InvalidParams", async () => {
    vi.stubGlobal("fetch", new FakeGitHub().fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    const unexpected = new RangeError("Unexpected.");
    vi.spyOn(HostReference, "fromJson").mockImplementation(() => {
      throw unexpected;
    });

    await context.activateAsync(part);
    const failure: unknown = await Calls.callAsync(context, "git-github.readReference", new HostReference("git-github", "octocat", "hello-world", 1).toJson())
      .then(() => null, (error: unknown) => error);
    await part.deactivateAsync();

    assert.equal(failure, unexpected);
  });

  it("drops the answers it kept once the sign-in ends, so signing in again asks GitHub afresh", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const user = FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" });
    const issue = { number: 1, title: "Found a bug", state: "open", state_reason: null, html_url: "https://github.com/octocat/hello-world/issues/1",
      user: null, created_at: "2026-11-01T10:00:00Z", comments: 0 };
    github.answer(user, FakeGitHub.json(issue, 200, { ETag: "\"a\"" }), FakeGitHub.json(grant),
      FakeGitHub.json({ access_token: "gho_token", token_type: "bearer", scope: "repo" }), user.clone(), FakeGitHub.json(issue));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const reference: JsonValue = new HostReference("git-github", "octocat", "hello-world", 1).toJson();

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    await Calls.callAsync(context, "git-github.readReference", reference);
    await Calls.callAsync(context, "git-github.signOut");
    await Calls.callAsync(context, "git-github.startSignIn");
    await vi.advanceTimersByTimeAsync(5_000);
    const again = await Calls.callAsync(context, "git-github.readReference", reference);
    await part.deactivateAsync();

    assert.deepEqual([HostItem.fromJson(again).title, github.urls().at(-1), github.requests.at(-1)?.header("If-None-Match")],
      ["Found a bug", "https://api.github.com/repos/octocat/hello-world/issues/1", null]);
  });

  it("answers a window's reference with its author's avatar as a data address, read without the token, and never the avatar's address", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const png: Uint8Array<ArrayBuffer> = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const issue = { number: 1, title: "Found a bug", state: "closed", state_reason: "completed", html_url: "https://github.com/octocat/hello-world/issues/1",
      user: { login: "octocat", avatar_url: avatarUrl }, created_at: "2026-11-01T10:00:00Z", closed_at: "2026-11-02T09:30:00Z", comments: 0 };
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json(issue), new Response(new Blob([png]), { status: 200, headers: { "Content-Type": "image/png" } }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    const answer = await Calls.callAsync(context, "git-github.readReference", new HostReference("git-github", "octocat", "hello-world", 1).toJson());
    await part.deactivateAsync();

    const item = HostItem.fromJson(answer);
    assert.deepEqual([item.author?.avatar, item.closedAt], [`data:image/png;base64,${Buffer.from(png).toString("base64")}`, Date.parse("2026-11-02T09:30:00Z")]);
    assert.deepEqual([github.urls().at(-1), github.requests.at(-1)?.header("Authorization")], ["https://avatars.githubusercontent.com/u/583231?s=64", null]);
    assert.ok(!JSON.stringify(answer).includes("avatars.githubusercontent.com"));
  });

  it("answers a run, a commit and a branch as JSON that reads back the same", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
    const run = { name: "CI", status: "completed", conclusion: "failure", html_url: "https://github.com/octocat/hello-world/actions/runs/30433642", actor: null,
      head_branch: "main", head_sha: sha, run_started_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:18:40Z" };
    const jobs = { total_count: 2, jobs: [{ status: "completed", conclusion: "failure" }, { status: "completed", conclusion: "success" }] };
    const commit = { sha, html_url: `https://github.com/octocat/hello-world/commit/${sha}`, author: null, stats: { additions: 3, deletions: 2 }, files: [{}],
      commit: { message: "Fix the key helper check\n\nMore words.", author: { name: "Kim", date: "2026-11-01T09:00:00Z" } } };
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json(run), FakeGitHub.json(jobs), FakeGitHub.json(commit), FakeGitHub.json({ name: "main", commit }), FakeGitHub.json([]));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    const answers = [await Calls.callAsync(context, "git-github.readRun", runReference.toJson()),
      await Calls.callAsync(context, "git-github.readCommit", commitReference.toJson()),
      await Calls.callAsync(context, "git-github.readBranch", branchReference.toJson())];
    await part.deactivateAsync();

    assert.deepEqual(answers, [new HostRun(runReference, "CI", CheckState.Failed, run.html_url, null, "main", sha, Date.parse(run.run_started_at),
      Date.parse(run.updated_at), 1, 1).toJson(), new HostCommit(commitReference, sha, "Fix the key helper check", commit.html_url,
      new HostPerson("Kim", null, null), Date.parse("2026-11-01T09:00:00Z"), 3, 2, 1).toJson(), new HostBranch(branchReference,
      "https://github.com/octocat/hello-world/tree/main", sha, "Fix the key helper check", new HostPerson("Kim", null, null),
      Date.parse("2026-11-01T09:00:00Z"), null).toJson()]);
  });

  it("answers a run's jobs and steps as JSON that reads back the same", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const started = "2026-11-01T10:00:00Z";
    const ended = "2026-11-01T10:18:40Z";
    const over = { status: "completed", conclusion: "failure", started_at: started, completed_at: ended };
    const url = "https://github.com/octocat/hello-world/actions/runs/30433642";
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ name: "CI", ...over, html_url: url, actor: null, head_branch: "main", head_sha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        run_started_at: started, updated_at: ended, display_title: "Greet by name", run_number: 128, run_attempt: 1, event: "push", pull_requests: null }),
      FakeGitHub.json({ total_count: 1, jobs: [{ ...over, id: 8, name: "Build", html_url: `${url}/job/8`, steps: [{ ...over, number: 1, name: "Test" }] }] }),
      FakeGitHub.json({ permissions: { push: true }, archived: false }));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    const answer = await Calls.callAsync(context, "git-github.readRunDetail", runReference.toJson());
    await part.deactivateAsync();

    const detail: HostRunDetail = HostRunDetail.fromJson(answer);
    assert.deepEqual([detail.toJson(), detail.title, detail.jobs[0]?.id, detail.jobs[0]?.steps[0]?.name, detail.isChangeable], [answer, "Greet by name", "8", "Test", true]);
  });

  it("answers a step's log as JSON that reads back the same, and writes neither the log nor its address to the module's log", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      new Response(null, { status: 302, headers: { Location: "https://abc.blob.core.windows.net/log?sig=secret" } }), new Response("Exit code 1.\n"));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    const answer = await Calls.callAsync(context, "git-github.readStepLog", new StepLogQuery(runReference, "8", 4).toJson());
    await part.deactivateAsync();

    assert.deepEqual([answer, HostStepLog.fromJson(answer).text], [{ outcome: "Read", text: "Exit code 1.", errorLines: [] }, "Exit code 1."]);
    assert.ok(!linesOf(context.fake.log).some(t => t.includes("Exit code 1.") || t.includes("blob.core.windows.net")));
  });

  it("answers a pull request's comment threads as JSON that reads back the same", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const comment = { id: 7, user: { login: "octocat", avatar_url: avatarUrl, html_url: "https://github.com/octocat" }, created_at: "2026-11-01T10:00:00Z", body: "Looks good." };
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ comments: 1, review_comments: 0 }), FakeGitHub.json([comment]), FakeGitHub.json([]));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));

    await context.activateAsync(part);
    await vi.advanceTimersByTimeAsync(0);
    const answer = await Calls.callAsync(context, "git-github.readPullRequestThreads", new HostReference("git-github", "octocat", "hello-world", 2).toJson());
    await part.deactivateAsync();

    assert.deepEqual(answer, new HostPullRequestThreads([new HostThread(14, ThreadStatus.None, null, null, [new HostComment(7, null,
      new HostPerson("octocat", null, "https://github.com/octocat"), Date.parse("2026-11-01T10:00:00Z"), "Looks good.")])], false).toJson());
  });

  it("opens a pull request only for the app's main process acting for a window, so only a person's click reaches GitHub", async () => {
    const github = new FakeGitHub();
    const pull = { number: 2, title: "Fix the bug", state: "open", draft: false, merged_at: null, html_url: "https://github.com/octocat/hello-world/pull/2",
      user: { login: "octocat", avatar_url: avatarUrl }, created_at: "2026-11-01T10:00:00Z", comments: 0, additions: 1, deletions: 0, changed_files: 1,
      head: { ref: "fix-bug", sha: "6dcb09b5b57875f334f61aebed695e2e4193db5e" }, base: { ref: "main" } };
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json(pull, 201));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const draft: JsonValue = new PullRequestDraft("github.com", "octocat/hello-world", "fix-bug", "main", "Fix the bug", "", false).toJson();

    await context.activateAsync(part);
    const refusals: (readonly string[] | null)[] = [];
    for (const caller of [new Caller("cli", null), new Caller("chat", 1), new Caller(ShellClients.mainProcess, null)])
      refusals.push(await Calls.callAsync(context, "git-github.createPullRequest", draft, caller.client, caller.window).then(() => null, Calls.failureOf));
    const requestsBefore = github.requests.length;
    const made = await Calls.callAsync(context, "git-github.createPullRequest", draft, ShellClients.mainProcess, 1);
    await part.deactivateAsync();

    const refusal = [FailureCode.Unauthorized, "Only a person's click in a window opens a pull request."];
    assert.deepEqual([refusals, requestsBefore], [[refusal, refusal, refusal], 1]);
    assert.deepEqual([github.urls().at(-1), HostItem.fromJson(made).url],
      ["https://api.github.com/repos/octocat/hello-world/pulls", "https://github.com/octocat/hello-world/pull/2"]);
  });

  it("approves, merges or closes a pull request only for the app's main process acting for a window, and tells any caller what the account may do", async () => {
    const github = new FakeGitHub();
    const head = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
    const standing = { data: { viewer: { databaseId: 583_231, login: "octocat" }, repository: { isArchived: false, viewerPermission: "WRITE", viewerDefaultMergeMethod: "MERGE", mergeCommitAllowed: true, squashMergeAllowed: false,
      rebaseMergeAllowed: false, pullRequest: { state: "OPEN", isDraft: false, headRefOid: head, baseRefName: "main", viewerDidAuthor: false, viewerCanClose: true, viewerCanMergeAsAdmin: false, latestOpinionatedReviews: null,
        mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: null, isMergeQueueEnabled: false, baseRef: null, statusCheckRollup: null,
        reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } } };
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }), FakeGitHub.json(standing),
      FakeGitHub.json(standing), FakeGitHub.json({}));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const pullRequest = new HostReference("git-github", "octocat", "hello-world", 7);
    const request: JsonValue = new PullRequestActionRequest(pullRequest, head, "main", PullRequestAction.Close).toJson();

    await context.activateAsync(part);
    const refusals: (readonly string[] | null)[] = [];
    for (const caller of [new Caller("cli", null), new Caller("chat", 1), new Caller(ShellClients.mainProcess, null)])
      refusals.push(await Calls.callAsync(context, "git-github.changePullRequest", request, caller.client, caller.window).then(() => null, Calls.failureOf));
    const requestsBefore = github.requests.length;
    const actions = await Calls.callAsync(context, "git-github.readPullRequestActions", pullRequest.toJson());
    const answer = await Calls.callAsync(context, "git-github.changePullRequest", request, ShellClients.mainProcess, 1);
    const other = new HostReference("git-gitlab", "octocat", "hello-world", 7);
    const elsewhere = [await Calls.callAsync(context, "git-github.readPullRequestActions", other.toJson()),
      await Calls.callAsync(context, "git-github.changePullRequest", new PullRequestActionRequest(other, head, "main", PullRequestAction.Close).toJson(), ShellClients.mainProcess, 1)];
    await part.deactivateAsync();

    const refusal = [FailureCode.Unauthorized, "Only a person's click in a window approves, merges or closes a pull request."];
    assert.deepEqual([refusals, requestsBefore], [[refusal, refusal, refusal], 1]);
    assert.deepEqual([PullRequestActions.fromJson(actions).commitId, answer, elsewhere], [head, { outcome: "Accepted", reason: null }, [null, null]]);
    assert.deepEqual([github.requests.length, github.requests.at(-1)?.init.method], [4, "PATCH"]);
  });

  it("runs a run again only for the app's main process acting for a window, so only a person's click reaches GitHub, and only for a request it can read", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json({ login: "octocat", name: "The Octocat", avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ id: 30_433_642, run_attempt: 1, status: "completed" }), FakeGitHub.json({}, 201));
    vi.stubGlobal("fetch", github.fetch);
    const part = new RuntimePart();
    const context = new RuntimeContext();
    context.secrets.values.set("git-github.signIn", JSON.stringify({ token: "gho_token", account: account.toJson() }));
    const request: JsonValue = new RunActionRequest(runReference, 1, RunAction.RerunAllJobs).toJson();

    await context.activateAsync(part);
    const refusals: (readonly string[] | null)[] = [];
    for (const caller of [new Caller("cli", null), new Caller("chat", 1), new Caller(ShellClients.mainProcess, null)])
      refusals.push(await Calls.callAsync(context, "git-github.changeRun", request, caller.client, caller.window).then(() => null, Calls.failureOf));
    const unread = await Calls.callAsync(context, "git-github.changeRun", { run: runReference.toJson() }, ShellClients.mainProcess, 1).then(() => null, Calls.failureOf);
    const requestsBefore = github.requests.length;
    const answer = await Calls.callAsync(context, "git-github.changeRun", request, ShellClients.mainProcess, 1);
    const other = new HostActivityReference("git-gitlab", "octocat", "hello-world", ReferenceKind.Run, "1");
    const elsewhere = await Calls.callAsync(context, "git-github.changeRun", new RunActionRequest(other, 1, RunAction.Cancel).toJson(), ShellClients.mainProcess, 1);
    await part.deactivateAsync();

    const refusal = [FailureCode.Unauthorized, "Only a person's click in a window runs a run again or cancels it."];
    assert.deepEqual([refusals, unread?.[0], requestsBefore], [[refusal, refusal, refusal], FailureCode.InvalidParams, 1]);
    assert.deepEqual([answer, elsewhere], [{ outcome: "Accepted", reason: null }, null]);
    assert.deepEqual(github.requests.slice(1).map(t => [t.init.method, t.url]), [
      [undefined, "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642"],
      ["POST", "https://api.github.com/repos/octocat/hello-world/actions/runs/30433642/rerun"]]);
  });
});
