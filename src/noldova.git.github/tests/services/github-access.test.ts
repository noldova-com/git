/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { Failure, FailureCode, SecretFailureReason } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeAppWindows, FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";
import { GitHubAccessGrant, GitHubAccessQuery, GitHubAccessRefusal } from "@noldova/git.github.protocol";
import { HostAccount, HostSignIn } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { RemoteUser } from "../../src/models/remote-user.ts";
import { GitHubAccess } from "../../src/services/github-access.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubDeviceFlow } from "../../src/services/github-device-flow.ts";
import { GitHubFolderUsers } from "../../src/services/github-folder-users.ts";
import { GitHubSignIn } from "../../src/services/github-sign-in.ts";
import { FakeGitHub, KeptSecrets } from "../fixtures/fake-github.fixture.ts";
import { FakeRepositories } from "../fixtures/fake-tools.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";

const grant = { device_code: "3584d83530557fdd1f46af8289938c8ef79f9dc5", user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 };
const signal: AbortSignal = new AbortController().signal;
const account: HostAccount = new HostAccount("octocat", "The Octocat", null, ["repo"]);

const REPOSITORY: GitHubAccessQuery = new GitHubAccessQuery("github.com", "octocat/hello-world");

interface IAccessSignIn {
  readonly current: HostSignIn;
  readonly token: string | null;
  readonly keptUnreadable: boolean;
}

class FakeSignIn implements IAccessSignIn {
  public reads: number = 0;
  public readonly token: string | null;
  public readonly keptUnreadable: boolean;
  private readonly signIn: HostSignIn;

  public constructor(signIn: HostSignIn, token: string | null, keptUnreadable: boolean = false) {
    this.signIn = signIn;
    this.token = token;
    this.keptUnreadable = keptUnreadable;
  }

  public get current(): HostSignIn {
    this.reads++;
    return this.signIn;
  }
}

class FakeAccounts {
  public readonly first: IAccessSignIn;
  private readonly others: ReadonlyMap<number, IAccessSignIn>;
  private readonly chosen: number | null;
  private readonly steps: string[];
  public readonly restored: Promise<void>;
  public isRestoring: boolean = false;

  public constructor(first: IAccessSignIn, others: ReadonlyMap<number, IAccessSignIn>, chosen: number | null, steps: string[],
    restored: Promise<void> = Promise.resolve()) {
    this.restored = restored;
    this.first = first;
    this.others = others;
    this.chosen = chosen;
    this.steps = steps;
  }

  public accountForAsync(host: string, path: string, _signal: AbortSignal, user: RemoteUser | null = null): Promise<number | null> {
    this.steps.push(`account ${host}/${path} ${Object.isNull(user) ? "kept" : String(user.name)}`);
    return Promise.resolve(this.chosen);
  }

  public signInOf(id: number): IAccessSignIn {
    return id === 1 ? this.first : this.others.get(id) ?? this.first;
  }
}

class FakeFolders {
  private readonly steps: string[];

  public constructor(steps: string[]) {
    this.steps = steps;
  }

  public userOfAsync(folder: string, remote: string, host: string, path: string): Promise<RemoteUser | null> {
    this.steps.push(`use ${folder} ${remote} ${host}/${path}`);
    return Promise.resolve(new RemoteUser(remote === "upstream" ? null : "hubot"));
  }
}

class Access {
  public static signInOf(github: FakeGitHub, secrets: FakeModuleSecrets = new FakeModuleSecrets()): GitHubSignIn {
    return new GitHubSignIn(new GitHubDeviceFlow(github.fetch, new GitHubAvatars(github.fetch, new FakeModuleLog())), secrets, new FakeAppWindows(), new FakeModuleLog(),
      () => undefined);
  }

  public static of(first: IAccessSignIn, others: ReadonlyMap<number, IAccessSignIn> = new Map(), chosen: number | null = null, steps: string[] = []): GitHubAccess {
    return new GitHubAccess(new FakeAccounts(first, others, chosen, steps), new FakeFolders(steps));
  }
}

describe("GitHubAccess", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("answers why there is no token while signed out or while a sign-in waits for its code, and the token with its login once signed in", async () => {
    const github = new FakeGitHub();
    github.answer(FakeGitHub.json(grant));
    const waiting = Access.signInOf(github);
    const secrets = new FakeModuleSecrets();
    new KeptSecrets(secrets).values.set("git-github.signIn", JSON.stringify({ token: "gho_kept", account: account.toJson() }));
    const restored = Access.signInOf(new FakeGitHub(), secrets);
    const before = await Access.of(waiting).accessAsync(signal);

    await waiting.startAsync();
    const whileWaiting = await Access.of(waiting).accessAsync(signal);
    await restored.restoreAsync();
    const signedIn = await Access.of(restored).accessAsync(signal);
    await restored.refusedAsync("gho_kept");
    const revoked = await Access.of(restored).accessAsync(signal);
    waiting.dispose();
    restored.dispose();

    assert.deepEqual([before, whileWaiting, signedIn, revoked], [
      new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub."),
      new GitHubAccessRefusal("The sign-in to GitHub isn't finished yet: enter its code at GitHub, or sign in again in Settings, GitHub."),
      new GitHubAccessGrant("gho_kept", "octocat"),
      new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.")
    ]);
  });

  it("answers no token for a held token without a signed-in account", async () => {
    const answer = await Access.of(new FakeSignIn(HostSignIn.signedOut(), "gho_stale")).accessAsync(signal);

    assert.deepEqual(answer, new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub."));
  });

  it("answers that the kept sign-in couldn't be read when Noldova Desktop refused to read it", async () => {
    const unreadable = new FakeModuleSecrets();
    unreadable.answer("readAsync", () => Promise.reject(KeptSecrets.failure(SecretFailureReason.Unprotected)));
    const signIn = Access.signInOf(new FakeGitHub(), unreadable);

    await signIn.restoreAsync();
    const answer = await Access.of(signIn).accessAsync(signal);
    signIn.dispose();

    assert.deepEqual(answer, new GitHubAccessRefusal("The GitHub sign-in kept on this computer couldn't be read; sign in again in Settings, GitHub."));
  });

  it("answers that the kept sign-in isn't read yet while Noldova Desktop isn't connected yet, and once connected with nothing kept or the kept token", async () => {
    const emptySecrets = new FakeModuleSecrets();
    const empty = new KeptSecrets(emptySecrets);
    empty.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    const emptyWindows = new FakeAppWindows();
    const nothingKept = new GitHubSignIn(new GitHubDeviceFlow(new FakeGitHub().fetch, new GitHubAvatars(new FakeGitHub().fetch, new FakeModuleLog())), emptySecrets, emptyWindows, new FakeModuleLog(), () => undefined);
    const keptSecrets = new FakeModuleSecrets();
    const kept = new KeptSecrets(keptSecrets);
    kept.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    const keptWindows = new FakeAppWindows();
    const restored = new GitHubSignIn(new GitHubDeviceFlow(new FakeGitHub().fetch, new GitHubAvatars(new FakeGitHub().fetch, new FakeModuleLog())), keptSecrets, keptWindows, new FakeModuleLog(), () => undefined);

    await nothingKept.restoreAsync();
    await restored.restoreAsync();
    const unconnected = await Promise.all([nothingKept, restored].map(t => Access.of(t).accessAsync(signal)));
    empty.readFailure = null;
    kept.readFailure = null;
    kept.values.set("git-github.signIn", JSON.stringify({ token: "gho_kept", account: account.toJson() }));
    emptyWindows.raiseChanged();
    keptWindows.raiseChanged();
    await vi.advanceTimersByTimeAsync(0);
    const connected = await Promise.all([nothingKept, restored].map(t => Access.of(t).accessAsync(signal)));
    nothingKept.dispose();
    restored.dispose();

    const signedOut = new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.");
    const unread = new GitHubAccessRefusal("The GitHub sign-in can't be read yet, because the system's keyring hasn't answered. Try again once it has.");
    assert.deepEqual(unconnected, [unread, unread]);
    assert.deepEqual(connected, [signedOut, new GitHubAccessGrant("gho_kept", "octocat")]);
  });

  it("waits for the system's keyring at most three seconds, answering at once when it answers and why there is no token when it doesn't", async () => {
    MockClock.use(1_800_000_000_000);
    const github = new FakeGitHub();
    const secrets = new FakeModuleSecrets();
    const store = new KeptSecrets(secrets);
    store.values.set("git-github.signIn", JSON.stringify({ token: "gho_kept", account: account.toJson() }));
    const release = store.holdRead();
    const signIn = Access.signInOf(github, secrets);
    const access = new GitHubAccess(new FakeAccounts(signIn, new Map(), null, [], signIn.restoreAsync()), new FakeFolders([]));
    const answers: unknown[] = [];
    const ask = async (asked: Promise<unknown>): Promise<void> => {
      answers.push(await asked);
    };

    const asked = [ask(access.accessAsync(signal)), ask(access.accessForAsync(REPOSITORY, signal))];
    await vi.advanceTimersByTimeAsync(2_999);
    const early: number = answers.length;
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(asked);
    const late = [access.accessAsync(signal), access.accessForAsync(REPOSITORY, signal)];
    release();
    const kept = await Promise.all(late);
    signIn.dispose();

    const unread = new GitHubAccessRefusal("The GitHub sign-in can't be read yet, because the system's keyring hasn't answered. Try again once it has.");
    assert.deepEqual([early, answers], [0, [unread, unread]]);
    assert.deepEqual([kept, vi.getTimerCount()], [Array.from({ length: 2 }, () => new GitHubAccessGrant("gho_kept", "octocat")), 0]);
  });

  it("stops waiting for the keyring once the call is aborted, with the signal's own reason", async () => {
    const stop = new AbortController();
    const reason = new RangeError("The call took too long.");
    const signIn = new FakeSignIn(HostSignIn.restoring(), null);
    const asked = new GitHubAccess(new FakeAccounts(signIn, new Map(), null, [], new Promise<void>(() => undefined)), new FakeFolders([])).accessAsync(stop.signal);

    stop.abort(reason);

    await assert.rejects(asked, t => t === reason);
  });

  it("says that the keyring hasn't answered, not that nobody is signed in, while an account a repository may be read with is still being read", async () => {
    const accounts = new FakeAccounts(new FakeSignIn(HostSignIn.signedOut(), null), new Map(), null, []);
    const access = new GitHubAccess(accounts, new FakeFolders([]));

    accounts.isRestoring = true;
    const whileRead = await access.accessForAsync(REPOSITORY, signal);
    accounts.isRestoring = false;
    const afterwards = await access.accessForAsync(REPOSITORY, signal);

    assert.deepEqual([whileRead, afterwards], [
      new GitHubAccessRefusal("The GitHub sign-in can't be read yet, because the system's keyring hasn't answered. Try again once it has."),
      new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.")]);
  });

  it("answers no token once the sign-in stops", async () => {
    const secrets = new FakeModuleSecrets();
    new KeptSecrets(secrets).values.set("git-github.signIn", JSON.stringify({ token: "gho_kept", account: account.toJson() }));
    const signIn = Access.signInOf(new FakeGitHub(), secrets);
    await signIn.restoreAsync();
    const before = await Access.of(signIn).accessAsync(signal);

    signIn.dispose();

    assert.deepEqual([before, signIn.token, await Access.of(signIn).accessAsync(signal)],
      [new GitHubAccessGrant("gho_kept", "octocat"), null, new GitHubAccessRefusal("Sign in to GitHub in Settings, GitHub.")]);
  });

  it("refuses an aborted call with the signal's reason, before reading the sign-in", async () => {
    const stop = new AbortController();
    const reason = new Error("The turn was cancelled.");
    stop.abort(reason);
    const signIn = new FakeSignIn(HostSignIn.signedIn(account), "gho_token");

    await assert.rejects(Access.of(signIn).accessAsync(stop.signal), t => t === reason);
    assert.equal(signIn.reads, 0);
  });

  it("answers the account the module reads a repository with, its host, and the first account's reason when none is signed in", async () => {
    const first = new FakeSignIn(HostSignIn.signedOut(), null, true);
    const second = new FakeSignIn(HostSignIn.signedIn(new HostAccount("hubot", null, null, ["repo"])), "gho_hubot");

    const answers = [await Access.of(first, new Map([[2, second]]), 2).accessForAsync(REPOSITORY, signal), await Access.of(first).accessForAsync(REPOSITORY, signal),
      await Access.of(first, new Map([[2, second]]), 2).accessAsync(signal)];

    assert.deepEqual(answers, [new GitHubAccessGrant("gho_hubot", "hubot", "github.com"),
      new GitHubAccessRefusal("The GitHub sign-in kept on this computer couldn't be read; sign in again in Settings, GitHub."),
      new GitHubAccessRefusal("The GitHub sign-in kept on this computer couldn't be read; sign in again in Settings, GitHub.")]);
  });

  it("refuses a repository on a GitHub Enterprise server, in any case, without reading its folder or choosing an account", async () => {
    const second = new FakeSignIn(HostSignIn.signedIn(new HostAccount("hubot", null, null, ["repo"])), "ghe_hubot");
    const steps: string[] = [];

    const answer = await Access.of(second, new Map([[2, second]]), 2, steps)
      .accessForAsync(new GitHubAccessQuery("GHE.example.com", "octocat/hello-world", "/home/kim/hello-world"), signal);

    assert.deepEqual([answer, steps],
      [new GitHubAccessRefusal("The GitHub module gives other modules access to github.com only; other GitHub servers aren't served yet."), []]);
  });

  it("refuses an aborted call for a repository with the signal's reason", async () => {
    const stop = new AbortController();
    const reason = new Error("The turn was cancelled.");
    stop.abort(reason);

    await assert.rejects(Access.of(new FakeSignIn(HostSignIn.signedOut(), null)).accessForAsync(REPOSITORY, stop.signal), t => t === reason);
  });

  it("chooses the account with the user name in a given folder's remote, origin unless another is named, or none, and with the kept name without a folder", async () => {
    const second = new FakeSignIn(HostSignIn.signedIn(new HostAccount("hubot", null, null, ["repo"])), "gho_hubot");
    const steps: string[] = [];
    const access = Access.of(new FakeSignIn(HostSignIn.signedOut(), null), new Map([[2, second]]), 2, steps);

    const answers = [await access.accessForAsync(new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/kim/hello-world"), signal),
      await access.accessForAsync(new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/kim/hello-world", "upstream"), signal),
      await access.accessForAsync(REPOSITORY, signal)];

    assert.deepEqual(answers.map(t => "login" in t ? t.login : null), ["hubot", "hubot", "hubot"]);
    assert.deepEqual(steps, ["use /home/kim/hello-world origin github.com/octocat/hello-world", "account github.com/octocat/hello-world hubot",
      "use /home/kim/hello-world upstream github.com/octocat/hello-world", "account github.com/octocat/hello-world null", "account github.com/octocat/hello-world kept"]);
  });

  it("answers for a folder Git can't read as it does without a folder, rather than failing the call", async () => {
    const second = new FakeSignIn(HostSignIn.signedIn(new HostAccount("hubot", null, null, ["repo"])), "gho_hubot");
    const repositories = new FakeRepositories();
    repositories.answer = new MethodFailureException(new Failure(FailureCode.NotFound, "The folder isn't a Git repository."));
    const steps: string[] = [];
    const access = new GitHubAccess(new FakeAccounts(new FakeSignIn(HostSignIn.signedOut(), null), new Map([[2, second]]), 2, steps),
      new GitHubFolderUsers(() => repositories));

    const answers = [await access.accessForAsync(new GitHubAccessQuery("github.com", "octocat/hello-world", "/home/kim/missing"), signal),
      await access.accessForAsync(REPOSITORY, signal)];

    assert.deepEqual([answers, steps], [[new GitHubAccessGrant("gho_hubot", "hubot", "github.com"), new GitHubAccessGrant("gho_hubot", "hubot", "github.com")],
      ["account github.com/octocat/hello-world kept", "account github.com/octocat/hello-world kept"]]);
  });
});
