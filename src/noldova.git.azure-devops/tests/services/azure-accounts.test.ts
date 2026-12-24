/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import { FailureCode, SecretFailureReason } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeAppWindows, FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";
import { AccountPick, HostAccount, HostReference, type HostSignIn, PullRequestHeadsQuery, SignInFailure, SignInState } from "@noldova/git.hosting.protocol";
import { afterEach, describe, it, vi } from "vitest";

import { PullRequestVote } from "../../src/models/pull-request-vote.ts";
import { AzureAccounts } from "../../src/services/azure-accounts.ts";
import { AzureApi } from "../../src/services/azure-api.ts";
import { AzureReads } from "../../src/services/azure-reads.ts";
import { AzureWrites } from "../../src/services/azure-writes.ts";
import { EntraFlow } from "../../src/services/entra-flow.ts";
import { FakeAzure, KeptSecrets } from "../fixtures/fake-azure.fixture.ts";

const signal: AbortSignal = new AbortController().signal;

class Kept {
  public readonly login: string;
  public readonly organization: string;

  public constructor(login: string, organization: string) {
    this.login = login;
    this.organization = organization;
  }
}

class CountWaiter {
  public readonly count: number;
  public readonly resolve: () => void;

  public constructor(count: number, resolve: () => void) {
    this.count = count;
    this.resolve = resolve;
  }
}

class Rig {
  public readonly azure: FakeAzure = new FakeAzure();
  public readonly secrets: FakeModuleSecrets = new FakeModuleSecrets();
  public readonly store: KeptSecrets = new KeptSecrets(this.secrets);
  public readonly appWindows: FakeAppWindows = new FakeAppWindows();
  public readonly log: FakeModuleLog = new FakeModuleLog();
  public readonly changes: string[] = [];
  public readonly keptChanges: (string | null)[] = [];
  public readonly listed: (readonly string[])[] = [];
  public readonly accounts: AzureAccounts = new AzureAccounts(new AzureApi(this.azure.fetch), new EntraFlow(this.azure.fetch), this.secrets, this.appWindows,
    this.log, (id, t) => this.change(id, t), () => this.tell());
  private readonly waiters: CountWaiter[] = [];

  public keep(kept: readonly Kept[], picks: readonly AccountPick[] = []): void {
    kept.forEach((t, index) => this.store.values.set(index === 0 ? "git-azure-devops.signIn" : `git-azure-devops.account${index + 1}`, Payloads.keptOf(t.login, t.organization)));
    this.store.values.set("git-azure-devops.accounts", JSON.stringify({
      accounts: kept.slice(1).map((t, index) => ({ id: index + 2, organization: t.organization, login: t.login })), picks: picks.map(t => t.toJson())
    }));
  }

  public async restoreAsync(kept: readonly Kept[]): Promise<void> {
    this.azure.answer(...kept.map(t => Answers.profileOf(t.login)));
    await this.accounts.restoreAsync();
    await this.azure.askedAsync(kept.length);
    await this.changedAsync(kept.length * 2);
    this.azure.requests.length = 0;
  }

  public changedAsync(count: number): Promise<void> {
    return this.changes.length >= count ? Promise.resolve() : new Promise<void>(resolve => {
      this.waiters.push(new CountWaiter(count, resolve));
    });
  }

  public index(): unknown {
    const value = this.store.values.get("git-azure-devops.accounts");
    return Object.isUndefined(value) ? undefined : JSON.parse(value);
  }

  public async savedAsync(): Promise<void> {
    await new Promise<void>(resolve => {
      setImmediate(resolve);
    });
  }

  public entries(): readonly (readonly (string | number | null)[])[] {
    return this.accounts.list.accounts.map(t => [t.id, t.signIn.account?.login ?? null, t.place]);
  }

  public authorizationOf(organization: string, host: string | null = null, path: string | null = null): string | null {
    return this.accounts.tokenFor(organization, host, path)?.authorization ?? null;
  }

  private tell(): void {
    const { notKept, accounts } = this.accounts.list;
    this.listed.push(accounts.map(t => t.signIn.state));
    if (notKept !== (this.keptChanges.at(-1) ?? null))
      this.keptChanges.push(notKept);
  }

  private change(id: number, signIn: HostSignIn): void {
    this.changes.push(Object.isNull(signIn.failure) ? `${id} ${signIn.state}` : `${id} ${signIn.state} ${signIn.failure}`);
    for (const waiter of this.waiters.filter(t => t.count <= this.changes.length)) {
      this.waiters.splice(this.waiters.indexOf(waiter), 1);
      waiter.resolve();
    }
  }
}

const mona: Kept = new Kept("mona@fabrikam.test", "Fabrikam");
const hubot: Kept = new Kept("hubot@contoso.test", "contoso");
const octo: Kept = new Kept("octo@fabrikam.test", "fabrikam");

class Answers {
  public static profileOf(login: string): Response {
    return FakeAzure.json({ authenticatedUser: { id: "d6245f20-2af8-44f4-9451-8107cb2767db", providerDisplayName: login,
      properties: { Account: { $type: "System.String", $value: login } } } });
  }

  public static refused(): Response {
    return new Response(null, { status: 401 });
  }
}

class Payloads {
  public static keptOf(login: string, organization: string): string {
    return JSON.stringify({ token: `pat-${login}`, organization, account: Expected.accountOf(login).toJson() });
  }
}

class Expected {
  public static accountOf(login: string): HostAccount {
    return new HostAccount(login, null, null, []);
  }

  public static basic(token: string): string {
    return `Basic ${Buffer.from(`:${token}`).toString("base64")}`;
  }
}

class Paths {
  public static repositoryOf(organization: string, name: string = "web"): string {
    return `${organization}/shop/_git/${name}`;
  }
}

describe("AzureAccounts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes no index while an account it names is still being read, starts no sign-in over one, and goes on by itself once it is read", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    const kept = rig.index();
    const pick = new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 1);
    let release: () => void = () => undefined;
    const second = new Promise<void>(resolve => {
      release = resolve;
    });
    rig.secrets.answer("readAsync", async name => {
      if (name === "git-azure-devops.account2")
        await second;
      return rig.store.values.get(name) ?? null;
    });
    rig.azure.answer(Answers.profileOf(mona.login), Answers.profileOf(hubot.login));

    rig.accounts.restore();
    const first: string = rig.accounts.signInOf(1).current.state;
    await vi.waitFor(() => assert.ok(rig.changes.includes("1 SignedIn")));
    rig.accounts.pick(pick);
    await rig.savedAsync();
    const started = await rig.accounts.signInOf(2).startSignInAsync("contoso");
    const whileRead = [first, started.state, rig.accounts.list.accounts.map(t => t.signIn.state), rig.index()];
    release();
    await vi.waitFor(() => assert.ok(rig.changes.includes("2 SignedIn")));
    await rig.savedAsync();

    assert.deepEqual(whileRead, ["Restoring", "Restoring", ["SignedIn", "Restoring"], kept]);
    assert.deepEqual([rig.entries().map(([id, login]) => [id, login]), rig.index()], [[[1, mona.login], [2, hubot.login]],
      { accounts: [{ id: 2, organization: hubot.organization, login: hubot.login }], picks: [pick.toJson()] }]);
  });

  it("restores a sign-in an earlier version kept as the first account, its place naming its organization, and writes no index while it is the only one", async () => {
    const rig = new Rig();
    rig.store.values.set("git-azure-devops.signIn", Payloads.keptOf(mona.login, mona.organization));

    await rig.restoreAsync([mona]);
    await rig.savedAsync();

    assert.deepEqual([rig.entries(), rig.index(), rig.accounts.isSignedIn], [[[1, mona.login, "dev.azure.com/fabrikam"]], undefined, true]);
  });

  it("restores every account the index names, each from its own secret, the first first", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot, octo]);

    await rig.restoreAsync([mona, hubot, octo]);

    assert.deepEqual(rig.entries(), [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"], [3, octo.login, "dev.azure.com/fabrikam"]]);
  });

  it("restores the first account once and each other account once, whatever the index repeats", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.set("git-azure-devops.accounts", JSON.stringify({ accounts: [1, 2, 2].map(id => ({ id, organization: hubot.organization, login: hubot.login })), picks: [] }));

    await rig.restoreAsync([mona, hubot]);

    assert.deepEqual(rig.entries(), [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"]]);
  });

  it("logs an account already kept whose secret removal breaks, and still lets it leave the list", async () => {
    const rig = new Rig();
    const twin: Kept = new Kept(mona.login, "fabrikam");
    rig.keep([mona, twin]);
    rig.store.removeFailure = new RangeError("Unexpected.");
    rig.azure.answer(Answers.profileOf(mona.login), Answers.profileOf(twin.login));

    await rig.accounts.restoreAsync();
    while (!rig.changes.includes("2 SignedOut AlreadyKept"))
      await rig.changedAsync(rig.changes.length + 1);
    await rig.savedAsync();

    assert.deepEqual(rig.entries(), [[1, mona.login, "dev.azure.com/fabrikam"]]);
    assert.ok(FakeAzure.linesOf(rig.log).includes("The Azure DevOps sign-in stopped on an unexpected failure: RangeError: Unexpected."));
  });

  it("drops an account the index names whose own secret is gone, and writes the index without it", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.delete("git-azure-devops.account2");

    await rig.restoreAsync([mona]);
    await rig.savedAsync();

    assert.deepEqual([rig.entries(), rig.index()], [[[1, mona.login, "dev.azure.com/fabrikam"]], { accounts: [], picks: [] }]);
  });

  it("keeps an added account whose own secret can't be read in the list and the index, signed out, so it restores once the secrets answer", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.readFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);
    rig.store.readFailureName = "git-azure-devops.account2";
    rig.azure.answer(Answers.profileOf(mona.login));
    await rig.accounts.restoreAsync();
    await rig.changedAsync(2);
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 1));
    await rig.savedAsync();

    assert.deepEqual([rig.entries(), rig.index()], [[[1, mona.login, "dev.azure.com/fabrikam"], [2, null, null]], {
      accounts: [{ id: 2, organization: null, login: null }], picks: [{ host: "dev.azure.com", path: Paths.repositoryOf("fabrikam"), account: 1 }]
    }]);
  });

  it("restores only the first account when the index can't be read, and says so", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.set("git-azure-devops.accounts", "{ not json");

    await rig.restoreAsync([mona]);

    assert.deepEqual([rig.entries(), FakeAzure.linesOf(rig.log)], [[[1, mona.login, "dev.azure.com/fabrikam"]],
      ["The Azure DevOps accounts kept on this computer couldn't be read; only the first account was restored."]]);
  });

  it("says why when the secrets refuse the index, and restores it once a window connects when they weren't connected yet", async () => {
    const refusing = new Rig();
    refusing.store.readFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);
    await refusing.accounts.restoreAsync();
    const waiting = new Rig();
    waiting.keep([mona, hubot]);
    waiting.store.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    await waiting.accounts.restoreAsync();
    const before = [waiting.entries(), waiting.appWindows.activeCallsOf("onChanged").length];
    waiting.store.readFailure = null;
    waiting.azure.answer(Answers.profileOf(mona.login), Answers.profileOf(hubot.login));
    waiting.appWindows.raiseChanged();
    await waiting.changedAsync(4);

    assert.deepEqual(FakeAzure.linesOf(refusing.log).at(-1), "The Azure DevOps accounts kept on this computer couldn't be read: The secret call failed.");
    assert.deepEqual([before, waiting.entries(), waiting.appWindows.activeCallsOf("onChanged").length], [[[[1, null, null]], 2],
      [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"]], 0]);
  });

  it("gives an account added while the restore reads the index an id the index doesn't name, and refuses one while the index can't be read", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    const read = rig.store.holdRead();
    const restoring = rig.accounts.restoreAsync();
    let signIn: () => void = () => undefined;
    const signing = new Promise<void>(resolve => {
      signIn = resolve;
    });
    const adding = rig.accounts.addAsync(async t => {
      await signing;
      return t.signInWithTokenAsync("pat-octo", "northwind", signal);
    });
    rig.azure.answer(Answers.profileOf(mona.login), Answers.profileOf(hubot.login));
    read();
    await restoring;
    rig.azure.answer(Answers.profileOf(octo.login));
    signIn();
    const entry = await adding;
    const waiting = new Rig();
    waiting.store.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    await waiting.accounts.restoreAsync();

    const refusal = await waiting.accounts.addAsync(t => t.signInWithTokenAsync("pat-octo", "northwind", signal))
      .then(() => null, (error: unknown) => error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null);

    assert.deepEqual([entry.id, rig.entries()], [3, [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"],
      [3, octo.login, "dev.azure.com/northwind"]]]);
    assert.deepEqual(refusal, [FailureCode.Unavailable,
      "The Azure DevOps accounts kept on this computer aren't read, so no account can be added until they are; the ones kept stay as they are."]);
  });

  it("keeps an account added while a restore waits, signed in, in the list and the index once its sign-in answers", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    const restored = rig.azure.hold();
    const restoring = rig.accounts.restoreAsync();
    await rig.azure.askedAsync(1);
    const signedIn = rig.azure.hold();

    const adding = rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-hubot", "contoso", signal));
    await rig.azure.askedAsync(2);
    restored(Answers.profileOf(mona.login));
    await restoring;
    signedIn(Answers.profileOf(hubot.login));
    const entry = await adding;
    await rig.savedAsync();

    assert.deepEqual([entry.id, entry.signIn.state, rig.entries(), rig.index()], [2, SignInState.SignedIn,
      [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"]], { accounts: [{ id: 2, organization: "contoso", login: hubot.login }], picks: [] }]);
  });

  it("keeps an index it can't read and the accounts' tokens, refusing an add and writing no pick over them", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.set("git-azure-devops.accounts", "{ not json");
    await rig.restoreAsync([mona]);

    const refusal = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-hubot", "contoso", signal))
      .then(() => null, (error: unknown) => error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null);
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 1));
    await rig.savedAsync();

    assert.deepEqual([refusal, rig.store.values.get("git-azure-devops.accounts"), rig.store.values.has("git-azure-devops.account2")], [[FailureCode.Unavailable,
      "The Azure DevOps accounts kept on this computer aren't read, so no account can be added until they are; the ones kept stay as they are."], "{ not json", true]);
  });

  it("writes through a reference as the account its repository reads with, else as the organization's last pick", async () => {
    const rig = new Rig();
    rig.keep([mona, octo]);
    await rig.restoreAsync([mona, octo]);
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "x"), 2));
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "y"), 1));
    const api = new AzureApi(rig.azure.fetch);
    const reads = new AzureReads(api, rig.accounts, rig.log);
    const writes = new AzureWrites(api, rig.accounts, reads);
    const person = "d6245f20-2af8-44f4-9451-8107cb2767db";
    const voted = (): Response => FakeAzure.json({ id: person, displayName: "Octo", uniqueName: octo.login, vote: 10, isRequired: false });
    const pull = { pullRequestId: 12, status: "active", isDraft: false, title: "Fold tag case", creationDate: "2027-01-15T09:30:00Z", sourceRefName: "refs/heads/fold",
      targetRefName: "refs/heads/main", lastMergeSourceCommit: { commitId: "a".repeat(40) }, repository: { id: "3411ebc1-d5aa-464f-9615-0b527bc66719", name: "x",
        project: { id: "7f3c2a10-0000-0000-0000-000000000003", name: "shop" } } };
    rig.azure.answer(FakeAzure.json({ value: [pull] }), FakeAzure.json({ authenticatedUser: { id: person } }), voted(),
      FakeAzure.json({ authenticatedUser: { id: person } }), voted());

    const [head] = (await reads.readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", Paths.repositoryOf("fabrikam", "x")), signal)).rows;
    assert.ok(!Object.isUndefined(head));
    await writes.voteAsync(new PullRequestVote(head.reference, 10), signal);
    await writes.voteAsync(new PullRequestVote(new HostReference("git-azure-devops", "fabrikam", "5b0e1c2d-0000-0000-0000-000000000004", 7), 10), signal);

    assert.deepEqual(rig.azure.requests.map(t => t.header("Authorization")), [...Array(3).fill(Expected.basic(`pat-${octo.login}`)), ...Array(2).fill(Expected.basic(`pat-${mona.login}`))]);
  });

  it("adds an account signed in with a token under the next id, keeping it in its own secret and in the index", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    await rig.restoreAsync([mona]);
    rig.azure.answer(Answers.profileOf(hubot.login));

    const entry = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-hubot", "contoso", signal));
    await rig.savedAsync();

    assert.deepEqual([entry.id, entry.signIn.state, entry.place, rig.entries(), rig.index(), JSON.parse(rig.store.values.get("git-azure-devops.account2") ?? "null").organization],
      [2, SignInState.SignedIn, "dev.azure.com/contoso", [[1, mona.login, "dev.azure.com/fabrikam"], [2, hubot.login, "dev.azure.com/contoso"]],
        { accounts: [{ id: 2, organization: "contoso", login: hubot.login }], picks: [] }, "contoso"]);
  });

  it("answers an added account whose token the organization refuses signed out with the failure, and lets it leave the list", async () => {
    const rig = new Rig();
    await rig.restoreAsync([]);
    rig.azure.answer(Answers.refused());

    const entry = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-hubot", "contoso", signal));

    assert.deepEqual([entry.id, entry.signIn.failure, entry.place, rig.entries(), rig.changes.at(-1)], [2, SignInFailure.Refused, "dev.azure.com/contoso", [[1, null, null]],
      "2 SignedOut Refused"]);
  });

  it("ends an added account that signs in to an organization as an account already kept there as already kept, and never answers it signed in", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    await rig.restoreAsync([mona]);
    rig.azure.answer(Answers.profileOf(mona.login));

    const entry = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-again", "fabrikam", signal));

    assert.deepEqual([entry.signIn.state, entry.signIn.failure, rig.entries(), rig.store.values.has("git-azure-devops.account2"), FakeAzure.linesOf(rig.log).at(-1)],
      [SignInState.SignedOut, SignInFailure.AlreadyKept, [[1, mona.login, "dev.azure.com/fabrikam"]], false,
        "An added Azure DevOps account signed in to an organization as an account already kept there, so its token was forgotten and it ended signed out as already kept."]);
  });

  it("keeps the same login signed in to two organizations as two accounts", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    await rig.restoreAsync([mona]);
    rig.azure.answer(Answers.profileOf(mona.login));

    const entry = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-contoso", "contoso", signal));

    assert.deepEqual([entry.signIn.state, rig.entries()], [SignInState.SignedIn, [[1, mona.login, "dev.azure.com/fabrikam"], [2, mona.login, "dev.azure.com/contoso"]]]);
  });

  it("keeps the first account when it signs in as an added account's login in its organization, and ends the added one as already kept", async () => {
    const rig = new Rig();
    rig.keep([new Kept("other@fabrikam.test", "fabrikam"), hubot]);
    await rig.restoreAsync([new Kept("other@fabrikam.test", "fabrikam"), hubot]);
    await rig.accounts.signOutAsync(1);
    rig.azure.answer(Answers.profileOf(hubot.login));

    await rig.accounts.signInOf(1).signInWithTokenAsync("pat-first", "contoso", signal);
    await rig.changedAsync(rig.changes.length + 1);

    assert.deepEqual([rig.entries(), rig.changes.at(-1)], [[[1, hubot.login, "dev.azure.com/contoso"]], "2 SignedOut AlreadyKept"]);
  });

  it("signs out an added account while the first stays signed in, forgetting its secret and its picks", async () => {
    const rig = new Rig();
    rig.keep([mona, octo], [new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2)]);
    await rig.restoreAsync([mona, octo]);

    const signedOut = await rig.accounts.signOutAsync(2);
    await rig.savedAsync();

    assert.deepEqual([signedOut.state, rig.entries(), rig.store.values.has("git-azure-devops.account2"), rig.index(), rig.authorizationOf("fabrikam")],
      [SignInState.SignedOut, [[1, mona.login, "dev.azure.com/fabrikam"]], false, { accounts: [], picks: [] }, Expected.basic(`pat-${mona.login}`)]);
  });

  it("keeps a first account that signs out in the list, signed out, while an added one stays signed in", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    await rig.restoreAsync([mona, hubot]);

    await rig.accounts.signOutAsync(1);

    assert.deepEqual([rig.entries(), rig.accounts.isSignedIn, rig.authorizationOf("contoso")], [[[1, null, "dev.azure.com/fabrikam"],
      [2, hubot.login, "dev.azure.com/contoso"]], true, Expected.basic(`pat-${hubot.login}`)]);
  });

  it("lists each signed-in account with its login, organization and token, the first first, and leaves out one that signs out while the other stays", async () => {
    const rig = new Rig();
    rig.keep([mona, octo, hubot]);
    await rig.restoreAsync([mona, octo, hubot]);
    const listed = (): readonly (readonly (string | number)[])[] => rig.accounts.signedIn.map(t => [t.id, t.login, t.organization, t.token.authorization]);

    const all = listed();
    await rig.accounts.signOutAsync(1);

    assert.deepEqual([all, listed()], [[[1, mona.login, mona.organization, Expected.basic(`pat-${mona.login}`)], [2, octo.login, octo.organization, Expected.basic(`pat-${octo.login}`)],
      [3, hubot.login, hubot.organization, Expected.basic(`pat-${hubot.login}`)]], [[2, octo.login, octo.organization, Expected.basic(`pat-${octo.login}`)],
      [3, hubot.login, hubot.organization, Expected.basic(`pat-${hubot.login}`)]]]);
  });

  it("keeps an added account its organization revoked in the list with its failure, and drops it when the person signs it out", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.azure.answer(Answers.profileOf(mona.login), Answers.refused());
    await rig.accounts.restoreAsync();
    await rig.changedAsync(4);
    const revoked = rig.entries();

    await rig.accounts.signOutAsync(2);

    assert.deepEqual([revoked, rig.accounts.list.accounts[1]?.signIn.failure, rig.entries()], [[[1, mona.login, "dev.azure.com/fabrikam"], [2, null, "dev.azure.com/contoso"]],
      undefined, [[1, mona.login, "dev.azure.com/fabrikam"]]]);
  });

  it("refuses an account it doesn't keep as NotFound, for a sign-in and a pick", async () => {
    const rig = new Rig();
    await rig.restoreAsync([]);

    for (const run of [() => rig.accounts.signInOf(2), () => rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2))])
      assert.throws(run, (error: unknown) => error instanceof MethodFailureException && error.failure.code === FailureCode.NotFound);
  });

  it("answers no account while none is signed in to the repository's organization, or for a path that isn't an Azure DevOps repository's", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    await rig.restoreAsync([mona]);

    assert.deepEqual([rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("contoso")), rig.accounts.accountFor("dev.azure.com", "fabrikam/web"),
      rig.accounts.accountFor("github.com", "fabrikam/web"), rig.authorizationOf("contoso")], [null, null, null, null]);
  });

  it("reads a repository with the account signed in to its organization, from any of the remote's forms", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    await rig.restoreAsync([mona, hubot]);

    assert.deepEqual([rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("contoso")), rig.accounts.accountFor("ssh.dev.azure.com", "v3/contoso/shop/web"),
      rig.accounts.accountFor("contoso.visualstudio.com", "shop/_git/web"), rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("Fabrikam")),
      rig.authorizationOf("CONTOSO")], [2, 2, 2, 1, Expected.basic(`pat-${hubot.login}`)]);
  });

  it("reads with the first account of two in one organization until the person picks the other, remembering the pick in the index", async () => {
    const rig = new Rig();
    rig.keep([mona, octo]);
    await rig.restoreAsync([mona, octo]);
    const before = rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam"));

    const picked = rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    await rig.savedAsync();

    assert.deepEqual([before, picked, rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam")), rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam", "api")),
      rig.authorizationOf("fabrikam", "dev.azure.com", Paths.repositoryOf("fabrikam")), rig.authorizationOf("fabrikam", "dev.azure.com", Paths.repositoryOf("fabrikam", "api")),
      rig.index()], [1, 2, 2, 1, Expected.basic(`pat-${octo.login}`), Expected.basic(`pat-${mona.login}`), {
      accounts: [{ id: 2, organization: "fabrikam", login: octo.login }], picks: [{ host: "dev.azure.com", path: Paths.repositoryOf("fabrikam"), account: 2 }]
    }]);
  });

  it("reads through a reference with the account last picked in its organization, else its first", async () => {
    const rig = new Rig();
    rig.keep([mona, octo, hubot]);
    await rig.restoreAsync([mona, octo, hubot]);
    const before = rig.authorizationOf("fabrikam");

    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("contoso"), 3));

    assert.deepEqual([before, rig.authorizationOf("fabrikam"), rig.authorizationOf("contoso")], [Expected.basic(`pat-${mona.login}`), Expected.basic(`pat-${octo.login}`),
      Expected.basic(`pat-${hubot.login}`)]);
  });

  it("answers an organization's account as a read through a reference takes it: the last pick there, else its first, else none", async () => {
    const rig = new Rig();
    rig.keep([mona, octo, hubot]);
    await rig.restoreAsync([mona, octo, hubot]);
    const before = [rig.accounts.accountIn("fabrikam"), rig.accounts.accountIn("contoso"), rig.accounts.accountIn("northwind")];

    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    const picked = [rig.accounts.accountIn("fabrikam"), rig.accounts.accountIn("FABRIKAM"), rig.accounts.accountIn("contoso")];
    await rig.accounts.signOutAsync(2);

    assert.deepEqual([before, picked, rig.accounts.accountIn("fabrikam")], [[1, 3, null], [2, 2, 3], 1]);
  });

  it("answers a repository's account by its own pick, never another repository's, and the organization's last pick without a repository", async () => {
    const rig = new Rig();
    rig.keep([mona, octo]);
    await rig.restoreAsync([mona, octo]);

    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "docs"), 2));

    assert.deepEqual([rig.accounts.accountIn("fabrikam", "dev.azure.com", Paths.repositoryOf("fabrikam", "site")), rig.accounts.accountIn("fabrikam", "dev.azure.com",
      Paths.repositoryOf("fabrikam", "docs")), rig.accounts.accountIn("fabrikam"), rig.authorizationOf("fabrikam", "dev.azure.com", Paths.repositoryOf("fabrikam", "site"))],
    [1, 2, 2, Expected.basic(`pat-${mona.login}`)]);
  });

  it("passes over a pick whose account is signed out or signed in to another organization, and matches a pick whatever the case", async () => {
    const rig = new Rig();
    rig.keep([mona, octo, hubot], [new AccountPick("DEV.azure.com", Paths.repositoryOf("Fabrikam"), 2), new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "api"), 3)]);
    await rig.restoreAsync([mona, octo, hubot]);
    const picked = rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam"));
    const elsewhere = rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam", "api"));

    await rig.accounts.signOutAsync(2);

    assert.deepEqual([picked, elsewhere, rig.accounts.accountFor("dev.azure.com", Paths.repositoryOf("fabrikam"))], [2, 1, 1]);
  });

  it("keeps the newest 200 picks, a repository picked again counting as new", async () => {
    const rig = new Rig();
    rig.keep([mona]);
    await rig.restoreAsync([mona]);

    for (let index = 0; index < 201; index++)
      rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", `web${index}`), 1));
    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "web1"), 1));
    await rig.savedAsync();
    const picks = (rig.index() as { picks: { path: string }[] }).picks.map(t => t.path);

    assert.deepEqual([picks.length, picks[0], picks.at(-1)], [200, Paths.repositoryOf("fabrikam", "web2"), Paths.repositoryOf("fabrikam", "web1")]);
  });

  it("holds and passes a refusal to every account's token, and waits on every account's check", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    await rig.restoreAsync([mona, hubot]);
    const token = rig.accounts.tokenFor("contoso");
    if (Object.isNull(token))
      throw new Error("Contoso has no account.");
    rig.azure.answer(Answers.refused());

    const held: boolean = rig.accounts.holds(token);
    await rig.accounts.refusedAsync(token);
    await rig.accounts.readyAsync();

    assert.deepEqual([held, rig.accounts.holds(token), rig.changes.at(-1), rig.entries()], [true, false, "2 SignedOut Revoked",
      [[1, mona.login, "dev.azure.com/fabrikam"], [2, null, "dev.azure.com/contoso"]]]);
  });

  it("says so when the index can't be kept, without failing the pick", async () => {
    const refusing = new Rig();
    refusing.keep([mona, octo]);
    await refusing.restoreAsync([mona, octo]);
    refusing.store.saveFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);
    const picked = refusing.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    await refusing.savedAsync();
    const broken = new Rig();
    broken.keep([mona, octo]);
    await broken.restoreAsync([mona, octo]);
    broken.store.saveFailure = new RangeError("Unexpected.");
    broken.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    await broken.savedAsync();

    assert.deepEqual([picked, FakeAzure.linesOf(refusing.log).at(-1)], [2,
      "The Azure DevOps accounts couldn't be kept on this computer; added accounts and chosen accounts last until the app closes."]);
    assert.match(FakeAzure.linesOf(broken.log).at(-1) ?? "", /RangeError: Unexpected\./);
    assert.deepEqual([refusing.keptChanges, broken.keptChanges], [["The secret call failed."], []]);
  });

  it("tells once why the index can't be kept, tries the same change again when it comes again, and takes it back once it is kept", async () => {
    const rig = new Rig();
    rig.keep([mona, octo]);
    await rig.restoreAsync([mona, octo]);
    const pick = new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2);
    const told: (string | null)[][] = [];
    for (const failure of [KeptSecrets.failure(SecretFailureReason.Unprotected), KeptSecrets.failure(SecretFailureReason.Unprotected),
      KeptSecrets.failure(SecretFailureReason.NotConnected), null]) {
      rig.store.saveFailure = failure;
      rig.accounts.pick(pick);
      await rig.savedAsync();
      told.push([...rig.keptChanges]);
    }

    const hints = ["The secret call failed.", "Restart the app, then try again."];
    assert.deepEqual([told, rig.accounts.list.notKept], [[hints.slice(0, 1), hints.slice(0, 1), hints, [...hints, null]], null]);
    assert.deepEqual(rig.index(), { accounts: [{ id: 2, organization: octo.organization, login: octo.login }], picks: [pick.toJson()] });
  });

  it("takes back that the index isn't kept once the accounts and picks are what was kept last", async () => {
    const rig = new Rig();
    await rig.accounts.restoreAsync();
    rig.store.saveFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);
    rig.store.saveFailureName = "git-azure-devops.accounts";
    rig.azure.answer(Answers.profileOf(hubot.login));

    const added = await rig.accounts.addAsync(t => t.signInWithTokenAsync("pat-hubot", "contoso", signal));
    await rig.savedAsync();
    const told = [...rig.keptChanges];
    await rig.accounts.signOutAsync(added.id);
    await rig.savedAsync();

    assert.deepEqual([added.signIn.state, told, rig.keptChanges, rig.index()], [SignInState.SignedIn, ["The secret call failed."], ["The secret call failed.", null], undefined]);
  });

  it("saves a change made again after its first save failed while the same change waited to be saved", async () => {
    const rig = new Rig();
    rig.keep([mona, octo], [new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 1)]);
    await rig.restoreAsync([mona, octo]);
    const saves: string[] = [];
    let fail: () => void = () => undefined;
    rig.secrets.answer("saveAsync", (_name, value) => {
      saves.push(value);
      return saves.length > 1 ? Promise.resolve() : new Promise<void>((_resolve, reject) => {
        fail = () => reject(KeptSecrets.failure(SecretFailureReason.Unprotected));
      });
    });
    const pickAsync = async (account: number): Promise<void> => {
      rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), account));
      await rig.savedAsync();
    };

    await pickAsync(2);
    await pickAsync(1);
    await pickAsync(2);
    fail();
    await rig.savedAsync();
    await pickAsync(1);

    assert.deepEqual([saves.length, saves[2] === saves[0], saves[3] === saves[1], saves[3] === saves[2]], [4, true, true, false]);
    assert.deepEqual(rig.keptChanges, ["The secret call failed.", null]);
  });

  it("keeps the newest change when an earlier one's save fails after it, saves it once, and tells nothing once disposed", async () => {
    const rig = new Rig();
    const disposed = new Rig();
    for (const each of [rig, disposed]) {
      each.keep([mona, octo]);
      await each.restoreAsync([mona, octo]);
    }
    const saves: string[] = [];
    let fail: () => void = () => undefined;
    rig.secrets.answer("saveAsync", (_name, value) => {
      saves.push(value);
      return saves.length > 1 ? Promise.resolve() : new Promise<void>((_resolve, reject) => {
        fail = () => reject(KeptSecrets.failure(SecretFailureReason.Unprotected));
      });
    });
    disposed.store.saveFailure = KeptSecrets.failure(SecretFailureReason.Unprotected);
    const release = disposed.store.holdSave();
    const newest = new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam", "docs"), 2);

    rig.accounts.pick(new AccountPick("dev.azure.com", Paths.repositoryOf("fabrikam"), 2));
    await rig.savedAsync();
    rig.accounts.pick(newest);
    rig.accounts.pick(newest);
    const whilePending = [...rig.keptChanges];
    fail();
    await rig.savedAsync();
    rig.accounts.pick(newest);
    await rig.savedAsync();
    disposed.accounts.pick(newest);
    await disposed.savedAsync();
    disposed.accounts.dispose();
    release();
    await disposed.savedAsync();

    assert.deepEqual([whilePending, rig.keptChanges, saves.length, saves.at(-1)?.includes("docs")], [[], ["The secret call failed.", null], 2, true]);
    assert.deepEqual(disposed.keptChanges, []);
  });

  it("lets an added account leave and passes on a sign-in that fails unexpectedly", async () => {
    const rig = new Rig();
    await rig.restoreAsync([]);
    const unexpected = new RangeError("Unexpected.");

    const failure: unknown = await rig.accounts.addAsync(() => Promise.reject(unexpected)).then(() => null, (t: unknown) => t);

    assert.deepEqual([failure, rig.entries(), rig.accounts.isSignedIn, rig.changes.filter(t => t.startsWith("2 "))], [unexpected, [[1, null, null]], false, []]);
  });

  it("reads through a reference with the organization's account when the repository named isn't an Azure DevOps one, or a pick's isn't", async () => {
    const rig = new Rig();
    rig.keep([mona, octo]);
    await rig.restoreAsync([mona, octo]);

    const picked = rig.accounts.pick(new AccountPick("github.com", "fabrikam/web", 2));

    assert.deepEqual([picked, rig.authorizationOf("fabrikam"), rig.authorizationOf("fabrikam", "github.com", "fabrikam/web")],
      [null, Expected.basic(`pat-${mona.login}`), Expected.basic(`pat-${mona.login}`)]);
  });

  it("passes on a read of the index, or a reading of it, that fails other than as the secrets' or the JSON's failure", async () => {
    const unexpected = new RangeError("Unexpected.");
    const refusing = new Rig();
    refusing.store.readFailure = unexpected;
    const readFailure: unknown = await refusing.accounts.restoreAsync().then(() => null, (t: unknown) => t);
    const broken = new Rig();
    broken.keep([mona, hubot]);
    broken.store.values.delete("git-azure-devops.signIn");
    vi.spyOn(JsonReader, "parseValue").mockImplementationOnce(() => {
      throw unexpected;
    });
    const parseFailure: unknown = await broken.accounts.restoreAsync().then(() => null, (t: unknown) => t);

    assert.deepEqual([readFailure, parseFailure, refusing.changes, broken.changes, FakeAzure.linesOf(refusing.log)], [unexpected, unexpected, ["1 SignedOut"], ["1 SignedOut"], []]);
  });

  it("waits for the keyring when only an added account is kept, and shows it before its own sign-in is read", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.delete("git-azure-devops.signIn");
    const index = rig.index();
    const states = (): unknown => rig.accounts.list.accounts.map(t => [t.id, t.signIn.state]);
    const release = rig.store.holdKeptReads();

    rig.accounts.restore();
    await rig.savedAsync();
    const started = await rig.accounts.signInOf(1).signInWithTokenAsync("pat-octo", "northwind", signal);
    const whileSilent = [started.state, states(), rig.changes.length, rig.listed.length];
    rig.azure.answer(Answers.profileOf(hubot.login));
    release();
    await rig.changedAsync(3);
    await rig.savedAsync();

    assert.deepEqual(whileSilent, [SignInState.Restoring, [[1, SignInState.Restoring]], 0, 0]);
    assert.deepEqual(rig.listed[0], [SignInState.Restoring, SignInState.Restoring]);
    assert.deepEqual([states(), rig.entries(), rig.index()], [[[1, SignInState.SignedOut], [2, SignInState.SignedIn]],
      [[1, null, null], [2, hubot.login, "dev.azure.com/contoso"]], index]);
  });

  it("waits with the first account, which isn't kept, until the app connects and the index is read", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.values.delete("git-azure-devops.signIn");
    let isConnected: boolean = false;
    rig.secrets.answer("readAsync", name => name === "git-azure-devops.accounts" && !isConnected ? Promise.reject(KeptSecrets.failure(SecretFailureReason.NotConnected))
      : Promise.resolve(rig.store.values.get(name) ?? null));

    rig.accounts.restore();
    await rig.savedAsync();
    const unconnected = [rig.accounts.list.accounts.map(t => t.signIn.state), rig.changes.length];
    isConnected = true;
    rig.azure.answer(Answers.profileOf(hubot.login));
    rig.appWindows.raiseChanged();
    await rig.changedAsync(3);
    await rig.savedAsync();

    assert.deepEqual(unconnected, [[SignInState.Restoring], 0]);
    assert.deepEqual([rig.accounts.list.accounts.map(t => t.signIn.state), rig.changes.filter(t => t.startsWith("1 "))],
      [[SignInState.SignedOut, SignInState.SignedIn], ["1 SignedOut"]]);
  });

  it("keeps an added account in the list and the index when its read fails in a way nothing expects", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.readFailure = new RangeError("Unexpected.");
    rig.store.readFailureName = "git-azure-devops.account2";
    rig.azure.answer(Answers.profileOf(mona.login));

    rig.accounts.restore();
    await rig.changedAsync(3);
    await rig.savedAsync();
    rig.accounts.pick(new AccountPick("dev.azure.com", "fabrikam/app/_git/app", 1));
    await rig.savedAsync();

    assert.deepEqual([rig.accounts.list.accounts.map(t => [t.id, t.signIn.state]), rig.accounts.signInOf(2).keptUnreadable],
      [[[1, SignInState.SignedIn], [2, SignInState.SignedOut]], true]);
    assert.deepEqual(rig.index(), { accounts: [{ id: 2, organization: null, login: null }], picks: [{ host: "dev.azure.com", path: "fabrikam/app/_git/app", account: 1 }] });
  });

  it("logs a restore that fails unexpectedly once a window connects", async () => {
    const rig = new Rig();
    rig.store.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    await rig.accounts.restoreAsync();

    rig.store.readFailure = new RangeError("Unexpected.");
    rig.appWindows.raiseChanged();
    await rig.savedAsync();

    assert.ok(FakeAzure.linesOf(rig.log).includes("The Azure DevOps sign-in stopped on an unexpected failure: RangeError: Unexpected."));
  });

  it("does nothing with an index whose read ends after it was disposed", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    const release = rig.store.holdRead();

    const restoring = rig.accounts.restoreAsync();
    rig.accounts.dispose();
    release();
    await restoring;

    assert.deepEqual([rig.accounts.list.accounts.map(t => t.id), rig.changes, rig.azure.requests.length], [[1], [], 0]);
  });

  it("stops every account and its changes once disposed", async () => {
    const rig = new Rig();
    rig.keep([mona, hubot]);
    rig.store.readFailure = KeptSecrets.failure(SecretFailureReason.NotConnected);
    await rig.accounts.restoreAsync();

    rig.accounts.dispose();
    await rig.accounts.restoreAsync();

    assert.deepEqual([rig.appWindows.activeCallsOf("onChanged").length, rig.changes.length], [0, 0]);
  });
});
