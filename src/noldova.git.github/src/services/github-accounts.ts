/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException, JsonReader } from "@noldova/context.json";
import { FailureCode, SecretFailureReason, SecretFailures } from "@noldova/desktop.protocol";
import { type IAppWindows, type IModuleLog, type IModuleSecrets, MethodFailureException } from "@noldova/desktop.runtime";
import { AccountPick, HostAccountEntry, HostAccountList, HostingProtocolException, type HostSignIn, RepositoryAccount, SignInState } from "@noldova/git.hosting.protocol";

import { GitHubException } from "../exceptions/github.exception.ts";
import type { IGitHubEventTokens } from "../interfaces/i-github-event-tokens.ts";
import type { AccountRead } from "../models/account-read.ts";
import { GitHubRepository } from "../models/github-repository.ts";
import { KeptAccount } from "../models/kept-account.ts";
import { KeptAccounts } from "../models/kept-accounts.ts";
import { NotKept } from "../models/not-kept.ts";
import type { RemoteUser } from "../models/remote-user.ts";
import { SignedInAccount } from "../models/signed-in-account.ts";
import type { TokenConnect } from "../models/token-connect.ts";
import { Resources } from "../resources.ts";
import type { MayAsk } from "../types/may-ask.ts";
import { GitHubApi } from "./github-api.ts";
import type { GitHubDeviceFlow } from "./github-device-flow.ts";
import { GitHubSignIn } from "./github-sign-in.ts";

export class GitHubAccounts implements IGitHubEventTokens {
  private static readonly firstId: number = 1;

  private readonly flow: GitHubDeviceFlow;
  private readonly secrets: IModuleSecrets;
  private readonly appWindows: IAppWindows;
  private readonly log: IModuleLog;
  private readonly api: GitHubApi;
  private readonly changed: (id: number, signIn: HostSignIn) => void;
  private readonly listChanged: () => void;
  private readonly entries: Map<number, GitHubSignIn> = new Map();
  private readonly found: Map<string, Promise<number | null>> = new Map();
  private readonly users: Map<string, string> = new Map();
  private readonly dropping: Map<number, Promise<void>> = new Map();
  private picks: readonly AccountPick[] = [];
  private kept: string | null = null;
  private saved: string | null = null;
  private notKept: string | null = null;
  private saves: number = 0;
  private isIndexRead: boolean = false;
  private isIndexPending: boolean = true;
  private reading: Promise<KeptAccounts | null> = Promise.resolve(null);
  private readonly indexAnswered: PromiseWithResolvers<void> = Promise.withResolvers<void>();
  private restoring: Promise<void> = Promise.resolve();
  private saving: Promise<void> = Promise.resolve();
  private unfollowWindows: (() => void) | null = null;
  private stopped: boolean = false;

  public constructor(flow: GitHubDeviceFlow, secrets: IModuleSecrets, appWindows: IAppWindows, log: IModuleLog, api: GitHubApi,
    changed: (id: number, signIn: HostSignIn) => void, listChanged: () => void) {
    this.flow = flow;
    this.secrets = secrets;
    this.appWindows = appWindows;
    this.log = log;
    this.api = api;
    this.changed = changed;
    this.listChanged = listChanged;
    this.entries.set(GitHubAccounts.firstId, this.make(GitHubAccounts.firstId));
  }

  public get first(): GitHubSignIn {
    return this.signInOf(GitHubAccounts.firstId);
  }

  public get list(): HostAccountList {
    return new HostAccountList([...this.entries].map(([id, signIn]) => new HostAccountEntry(id, signIn.current,
      signIn.host === Resources.host ? null : signIn.host)), undefined, this.notKept);
  }

  public get isRestoring(): boolean {
    return [...this.entries.values()].some(t => t.current.state === SignInState.Restoring);
  }

  public get signedIn(): readonly SignedInAccount[] {
    return this.signedInOn(Resources.host);
  }

  public signedInOn(host: string): readonly SignedInAccount[] {
    const server: string = host.toLowerCase();
    const accounts: SignedInAccount[] = [];
    for (const [id, signIn] of this.entries) {
      const token: string | null = signIn.token;
      const login: string | undefined = signIn.current.account?.login;
      if (!Object.isNull(token) && !Object.isUndefined(login) && signIn.host === server)
        accounts.push(new SignedInAccount(id, login, token));
    }
    return accounts;
  }

  public hostOf(account: number): string | null {
    return this.entries.get(account)?.host ?? null;
  }

  public serves(host: string): boolean {
    const server: string = host.toLowerCase();
    return server === Resources.host || [...this.entries.values()].some(t => t.host === server);
  }

  public get restored(): Promise<void> {
    return this.restoring;
  }

  // Why an account kept for the host may be missing from the signed-in ones, or null when every kept one was read.
  public unreadReasonOf(host: string): string | null {
    const server: string = host.toLowerCase();
    const signIns: readonly GitHubSignIn[] = [...this.entries.values()].filter(t => t.host === server);
    if (signIns.some(t => t.current.state === SignInState.Restoring) || this.isIndexPending)
      return Resources.accessRestoringReason;
    if (!this.isIndexRead)
      return Resources.accountsUnreadReason;
    return signIns.some(t => t.keptUnreadable) ? Resources.accessUnreadableReason : null;
  }

  // The same while the account chosen for the repository, by its remote's user name or by the person's pick, is the missing one or may be it. The picks are
  // kept with the list of accounts, so without the list any account may be the picked one.
  public unreadChoiceOf(host: string, path: string): string | null {
    const reason: string | null = this.unreadReasonOf(host);
    if (Object.isNull(reason) || !Object.isNull(this.namedFor(host, path)))
      return null;
    const pick: AccountPick | undefined = this.picks.find(t => GitHubAccounts.isSameRepository(t, host, path));
    if (Object.isUndefined(pick))
      return !this.isIndexRead || this.users.has(GitHubAccounts.keyOf(host, path)) ? reason : null;
    return this.signedInOn(host).some(t => t.id === pick.account) ? null : reason;
  }

  public restore(): void {
    this.restoring = this.restoreAsync().catch((error: unknown) => this.log.write(Resources.formatSignInBroken(String(error))));
  }

  public async restoreAsync(): Promise<void> {
    if (this.stopped)
      return;
    await Promise.all([this.signInOf(GitHubAccounts.firstId).restoreAsync(), this.restoreAddedAsync()]);
    this.save();
  }

  public signInOf(id: number): GitHubSignIn {
    const signIn: GitHubSignIn | undefined = this.entries.get(id);
    if (Object.isUndefined(signIn))
      throw GitHubApi.failure(FailureCode.NotFound, Resources.unknownAccountMessage);
    return signIn;
  }

  public async addAsync(): Promise<HostAccountEntry> {
    await this.reading;
    if (!this.isIndexRead)
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.accountsUnreadMessage);
    const id: number = Math.max(...this.entries.keys()) + 1;
    const signIn: GitHubSignIn = this.make(id);
    this.entries.set(id, signIn);
    return new HostAccountEntry(id, await signIn.startAsync());
  }

  public async connectAsync(connect: TokenConnect, signal: AbortSignal): Promise<HostAccountEntry> {
    const host: string = connect.host.toLowerCase();
    if (!Resources.enterpriseHostPattern.test(host) || host === Resources.host)
      throw GitHubApi.failure(FailureCode.InvalidParams, Resources.enterpriseHostMessage);
    await this.reading;
    if (!this.isIndexRead)
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.accountsUnreadMessage);
    const read: AccountRead = await this.readTokenAsync(host, connect.token, signal);
    if (read.account.scopes.length > 0 && !read.account.scopes.includes(Resources.scope))
      throw GitHubApi.failure(FailureCode.Unauthorized, Resources.formatScopeMissing(host));
    const id: number = Math.max(...this.entries.keys()) + 1;
    const signIn: GitHubSignIn = this.make(id, host);
    this.entries.set(id, signIn);
    await signIn.adoptAsync(connect.token, read, signal);
    await this.dropping.get(id);
    const answer: HostSignIn = signIn.current;
    if (answer.state !== SignInState.SignedIn && this.entries.has(id)) {
      this.leave(id);
      this.publish(id, answer);
    }
    return new HostAccountEntry(id, answer, host);
  }

  public async signOutAsync(id: number): Promise<HostSignIn> {
    const signIn: GitHubSignIn = this.signInOf(id);
    const answer: HostSignIn = await signIn.signOutAsync();
    if (id !== GitHubAccounts.firstId && this.entries.has(id)) {
      this.leave(id);
      this.publish(id, answer);
    }
    return answer;
  }

  public async pickAsync(pick: AccountPick, signal: AbortSignal): Promise<RepositoryAccount> {
    this.signInOf(pick.account);
    const others: readonly AccountPick[] = this.picks.filter(t => !GitHubAccounts.isSameRepository(t, pick.host, pick.path));
    this.picks = [...others, pick].slice(-Resources.picksCap);
    this.found.delete(GitHubAccounts.keyOf(pick.host, pick.path));
    this.save();
    return this.repositoryAccountAsync(pick.host, pick.path, signal);
  }

  public async repositoryAccountAsync(host: string, path: string, signal: AbortSignal): Promise<RepositoryAccount> {
    const id: number | null = await this.accountForAsync(host, path, signal);
    return Object.isNull(id) ? new RepositoryAccount(null) : new RepositoryAccount(id, undefined, this.namedFor(host, path) === id);
  }

  public useUser(host: string, path: string, user: string | null): void {
    const key: string = GitHubAccounts.keyOf(host, path);
    this.users.delete(key);
    if (Object.isNull(user))
      return;
    this.users.set(key, user.toLowerCase());
    for (const old of [...this.users.keys()].slice(0, -Resources.usersCap))
      this.users.delete(old);
  }

  public async accountForAsync(host: string, path: string, signal: AbortSignal, user: RemoteUser | null = null, mayAsk?: MayAsk): Promise<number | null> {
    const signedIn: readonly SignedInAccount[] = this.signedInOn(host);
    const first: SignedInAccount | undefined = signedIn[0];
    if (Object.isUndefined(first))
      return null;
    const named: number | null = Object.isNull(user) ? this.namedFor(host, path) : this.loginOf(host, user.name);
    if (!Object.isNull(named))
      return named;
    const pick: number | undefined = this.picks.find(t => GitHubAccounts.isSameRepository(t, host, path))?.account;
    if (!Object.isUndefined(pick) && signedIn.some(t => t.id === pick))
      return pick;
    if (signedIn.length === 1)
      return first.id;
    const key: string = GitHubAccounts.keyOf(host, path);
    const running: Promise<number | null> | undefined = this.found.get(key);
    const found: Promise<number | null> = running ?? this.probeAsync(key, host, path, signedIn, first.id, mayAsk);
    this.found.set(key, found);
    const id: number | null = await found;
    signal.throwIfAborted();
    if (Object.isNull(id))
      return Object.isUndefined(running) ? null : await this.accountForAsync(host, path, signal, user, mayAsk);
    const now: readonly SignedInAccount[] = this.signedInOn(host);
    return now.some(t => t.id === id) ? id : now[0]?.id ?? null;
  }

  public async tokenForAsync(host: string, path: string, signal: AbortSignal, user: RemoteUser | null = null, mayAsk?: MayAsk): Promise<string | null> {
    const id: number | null = await this.accountForAsync(host, path, signal, user, mayAsk);
    return Object.isNull(id) ? null : this.signInOf(id).token;
  }

  private namedFor(host: string, path: string): number | null {
    return this.loginOf(host, this.users.get(GitHubAccounts.keyOf(host, path)) ?? null);
  }

  private loginOf(host: string, user: string | null): number | null {
    const name: string | undefined = user?.toLowerCase();
    return this.signedInOn(host).find(t => t.login.toLowerCase() === name)?.id ?? null;
  }

  public holds(token: string): boolean {
    return [...this.entries.values()].some(t => t.token === token);
  }

  public async refusedAsync(token: string): Promise<void> {
    await Promise.all([...this.entries.values()].map(t => t.refusedAsync(token)));
  }

  public dispose(): void {
    this.stopped = true;
    this.unfollowWindows?.();
    this.unfollowWindows = null;
    for (const signIn of this.entries.values())
      signIn.dispose();
  }

  private make(id: number, host: string = Resources.host): GitHubSignIn {
    const first: boolean = id === GitHubAccounts.firstId;
    return new GitHubSignIn(this.flow, this.secrets, this.appWindows, this.log, t => this.onChanged(id, t),
      first ? Resources.signInSecret : Resources.formatAccountSecret(id), host, first ? this.indexAnswered.promise : null);
  }

  private async readTokenAsync(host: string, token: string, signal: AbortSignal): Promise<AccountRead> {
    let read: AccountRead | null;
    try {
      read = await this.flow.readAccountAsync(token, signal, host);
    }
    catch (error) {
      if (!(error instanceof GitHubException))
        throw error;
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.formatServerUnreachable(host));
    }
    if (Object.isNull(read))
      throw GitHubApi.failure(FailureCode.Unauthorized, Resources.formatTokenRefused(host));
    return read;
  }

  private onChanged(id: number, signIn: HostSignIn): void {
    const twin: number | undefined = this.twinOf(id, signIn);
    if (!Object.isUndefined(twin)) {
      this.drop(twin);
      if (twin === id)
        return;
    }
    if (id !== GitHubAccounts.firstId && signIn.state === SignInState.SignedOut && Object.isNull(signIn.failure) && !this.signInOf(id).keptUnreadable)
      this.leave(id);
    this.publish(id, signIn);
  }

  private publish(id: number, signIn: HostSignIn): void {
    this.found.clear();
    this.save();
    this.changed(id, signIn);
  }

  private twinOf(id: number, signIn: HostSignIn): number | undefined {
    const host: string = this.signInOf(id).host;
    const login: string | null = GitHubAccounts.loginOf(signIn);
    const other: number | undefined = Object.isNull(login) ? undefined : [...this.entries].find(([t, entry]) => t !== id && entry.host === host
      && GitHubAccounts.loginOf(entry.current) === login)?.[0];
    if (Object.isUndefined(other))
      return undefined;
    return id === GitHubAccounts.firstId ? other : id;
  }

  private drop(id: number): void {
    const signIn: GitHubSignIn = this.signInOf(id);
    this.log.write(Resources.accountAlreadyKept);
    this.dropping.set(id, Promise.resolve().then(() => signIn.alreadyKeptAsync())
      .catch((error: unknown) => this.log.write(Resources.formatSignInBroken(String(error)))));
  }

  private leave(id: number): void {
    this.signInOf(id).dispose();
    this.entries.delete(id);
    this.dropping.delete(id);
    this.picks = this.picks.filter(t => t.account !== id);
  }

  private async probeAsync(key: string, host: string, path: string, signedIn: readonly SignedInAccount[], first: number,
    mayAsk?: MayAsk): Promise<number | null> {
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (Object.isNull(repository))
      return first;
    let isSure: boolean = true;
    let isWithheld: boolean = false;
    const asking: MayAsk = t => {
      isWithheld = !(mayAsk?.(t) ?? true);
      return !isWithheld;
    };
    for (const account of signedIn) {
      try {
        if (!Object.isNull(await this.api.getAsync(repository.host, repository.path, account.token, new AbortController().signal, false, asking)))
          return account.id;
        if (isWithheld) {
          this.found.delete(key);
          return null;
        }
      }
      catch (error) {
        if (!GitHubApi.isAnswered(error)) {
          this.found.delete(key);
          return first;
        }
        isSure = false;
        if (GitHubApi.isUnauthorized(error))
          await this.refusedAsync(account.token);
      }
    }
    if (!isSure)
      this.found.delete(key);
    return first;
  }

  private async restoreAddedAsync(): Promise<void> {
    let restored: Promise<void> = Promise.resolve();
    this.reading = this.readKeptAsync();
    try {
      restored = this.restoreKeptAsync(await this.reading);
    }
    finally {
      if (Object.isNull(this.unfollowWindows)) {
        this.isIndexPending = false;
        this.indexAnswered.resolve();
      }
    }
    await restored;
  }

  private async restoreKeptAsync(kept: KeptAccounts | null): Promise<void> {
    if (Object.isNull(kept) || this.stopped)
      return;
    for (const account of kept.accounts) {
      if (!this.entries.has(account.id))
        this.entries.set(account.id, this.make(account.id, account.host));
    }
    this.picks = kept.picks;
    const restored: Promise<void[]> = Promise.all(kept.accounts.map(t => this.signInOf(t.id).restoreAsync()));
    if (kept.accounts.length > 0)
      this.listChanged();
    await restored;
  }

  private async readKeptAsync(): Promise<KeptAccounts | null> {
    let kept: string | null;
    try {
      kept = await this.secrets.readAsync(Resources.accountsSecret);
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      if (SecretFailures.reasonOf(error.failure) === SecretFailureReason.NotConnected && Object.isNull(this.unfollowWindows))
        this.unfollowWindows = this.appWindows.onChanged(() => this.restoreOnceConnected());
      else
        this.log.write(Resources.formatKeptAccountsUnread(error.failure.message));
      return null;
    }
    this.kept = kept;
    this.saved = kept;
    if (Object.isNull(kept)) {
      this.isIndexRead = true;
      return null;
    }
    try {
      const read: KeptAccounts = KeptAccounts.fromJson(JsonReader.parseValue(kept));
      this.isIndexRead = true;
      return read;
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.log.write(Resources.keptAccountsUnreadable);
      return null;
    }
  }

  private restoreOnceConnected(): void {
    this.unfollowWindows?.();
    this.unfollowWindows = null;
    this.restore();
  }

  private save(): void {
    const accounts: KeptAccount[] = [];
    for (const [id, signIn] of this.entries) {
      const login: string | null = signIn.current.account?.login ?? null;
      if (id !== GitHubAccounts.firstId && (!Object.isNull(login) || signIn.keptUnreadable))
        accounts.push(new KeptAccount(id, signIn.host, login));
    }
    const value: string = JSON.stringify(new KeptAccounts(accounts, this.picks).toJson());
    if (this.stopped || !this.isIndexRead || this.isRestoring)
      return;
    if (value === this.kept || (Object.isNull(this.kept) && accounts.length === 0 && this.picks.length === 0)) {
      if (this.kept === this.saved)
        this.tellNotKept(null);
      return;
    }
    this.kept = value;
    const save: number = ++this.saves;
    this.saving = this.saving.then(() => this.saveAsync(value, save)).catch((error: unknown) => this.log.write(Resources.formatSignInBroken(String(error))));
  }

  private async saveAsync(value: string, save: number): Promise<void> {
    try {
      await this.secrets.saveAsync(Resources.accountsSecret, value);
    }
    catch (error) {
      if (save === this.saves)
        this.kept = this.saved;
      if (!(error instanceof MethodFailureException))
        throw error;
      this.log.write(Resources.accountsNotKept);
      this.tellNotKept(NotKept.hintOf(error));
      return;
    }
    this.saved = value;
    this.tellNotKept(null);
  }

  private tellNotKept(notKept: string | null): void {
    if (this.stopped || this.notKept === notKept)
      return;
    this.notKept = notKept;
    this.listChanged();
  }

  private static loginOf(signIn: HostSignIn): string | null {
    return Object.isNull(signIn.account) ? null : signIn.account.login.toLowerCase();
  }

  public static isSameKey(host: string, path: string, otherHost: string, otherPath: string): boolean {
    return GitHubAccounts.keyOf(host, path) === GitHubAccounts.keyOf(otherHost, otherPath);
  }

  private static keyOf(host: string, path: string): string {
    const key: string = Resources.formatDraftSubject(host, path).toLowerCase();
    return key.endsWith(Resources.gitSuffix) ? key.slice(0, -Resources.gitSuffix.length) : key;
  }

  private static isSameRepository(pick: AccountPick, host: string, path: string): boolean {
    return pick.host.toLowerCase() === host.toLowerCase() && pick.path.toLowerCase() === path.toLowerCase();
  }
}
