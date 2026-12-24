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
import { AccountPick, HostAccountEntry, HostAccountList, HostingProtocolException, type HostSignIn, SignInFailure, SignInState } from "@noldova/git.hosting.protocol";

import type { IAzureTokens } from "../interfaces/i-azure-tokens.ts";
import type { AzureCredential } from "../models/azure-credential.ts";
import { AzureRepository } from "../models/azure-repository.ts";
import type { HeldSignIn } from "../models/held-sign-in.ts";
import { KeptAccount } from "../models/kept-account.ts";
import { KeptAccounts } from "../models/kept-accounts.ts";
import { NotKept } from "../models/not-kept.ts";
import { SignedInAccount } from "../models/signed-in-account.ts";
import { Resources } from "../resources.ts";
import { AzureApi } from "./azure-api.ts";
import type { EntraFlow } from "./entra-flow.ts";
import { AzureSignIn } from "./azure-sign-in.ts";

export class AzureAccounts implements IAzureTokens {
  private static readonly firstId: number = 1;

  private readonly api: AzureApi;
  private readonly flow: EntraFlow;
  private readonly secrets: IModuleSecrets;
  private readonly appWindows: IAppWindows;
  private readonly log: IModuleLog;
  private readonly changed: (id: number, signIn: HostSignIn) => void;
  private readonly listChanged: () => void;
  private readonly entries: Map<number, AzureSignIn> = new Map();
  private readonly dropping: Map<number, Promise<void>> = new Map();
  private picks: readonly AccountPick[] = [];
  private kept: string | null = null;
  private saved: string | null = null;
  private notKept: string | null = null;
  private saves: number = 0;
  private isIndexRead: boolean = false;
  private reading: Promise<KeptAccounts | null> = Promise.resolve(null);
  private readonly indexAnswered: PromiseWithResolvers<void> = Promise.withResolvers<void>();
  private saving: Promise<void> = Promise.resolve();
  private unfollowWindows: (() => void) | null = null;
  private stopped: boolean = false;

  public constructor(api: AzureApi, flow: EntraFlow, secrets: IModuleSecrets, appWindows: IAppWindows, log: IModuleLog,
    changed: (id: number, signIn: HostSignIn) => void, listChanged: () => void) {
    this.api = api;
    this.flow = flow;
    this.secrets = secrets;
    this.appWindows = appWindows;
    this.log = log;
    this.changed = changed;
    this.listChanged = listChanged;
    this.entries.set(AzureAccounts.firstId, this.make(AzureAccounts.firstId));
  }

  public get list(): HostAccountList {
    return new HostAccountList([...this.entries].map(([id, signIn]) => new HostAccountEntry(id, signIn.current, signIn.place)), undefined, this.notKept);
  }

  public get isSignedIn(): boolean {
    return [...this.entries.values()].some(t => !Object.isNull(t.token));
  }

  public get signedIn(): readonly SignedInAccount[] {
    return [...this.entries].flatMap(([id, signIn]) => {
      const held: HeldSignIn | null = signIn.holding;
      return Object.isNull(held) ? [] : [new SignedInAccount(id, held.login, held.organization, held.token)];
    });
  }

  public restore(): void {
    this.restoreAsync().catch((error: unknown) => this.log.write(Resources.formatSignInBroken(String(error))));
  }

  public async restoreAsync(): Promise<void> {
    if (this.stopped)
      return;
    await Promise.all([this.signInOf(AzureAccounts.firstId).restoreAsync(), this.restoreAddedAsync()]);
    this.save();
  }

  public signInOf(id: number): AzureSignIn {
    const signIn: AzureSignIn | undefined = this.entries.get(id);
    if (Object.isUndefined(signIn))
      throw AzureApi.failure(FailureCode.NotFound, Resources.unknownAccountMessage);
    return signIn;
  }

  public async addAsync(signIn: (account: AzureSignIn) => Promise<HostSignIn>): Promise<HostAccountEntry> {
    await this.reading;
    if (!this.isIndexRead)
      throw AzureApi.failure(FailureCode.Unavailable, Resources.accountsUnreadMessage);
    const id: number = Math.max(...this.entries.keys()) + 1;
    const added: AzureSignIn = this.make(id);
    this.entries.set(id, added);
    try {
      await signIn(added);
    }
    catch (error) {
      this.leave(id);
      throw error;
    }
    await this.dropping.get(id);
    const entry: HostAccountEntry = new HostAccountEntry(id, added.current, added.place);
    if (added.current.state === SignInState.SignedOut && this.entries.has(id)) {
      this.leave(id);
      this.publish(id, added.current);
    }
    return entry;
  }

  public async signOutAsync(id: number): Promise<HostSignIn> {
    const signIn: AzureSignIn = this.signInOf(id);
    const answer: HostSignIn = await signIn.signOutAsync();
    if (id !== AzureAccounts.firstId && this.entries.has(id)) {
      this.leave(id);
      this.publish(id, answer);
    }
    return answer;
  }

  public pick(pick: AccountPick): number | null {
    this.signInOf(pick.account);
    const others: readonly AccountPick[] = this.picks.filter(t => !AzureAccounts.isSameRepository(t, pick.host, pick.path));
    this.picks = [...others, pick].slice(-Resources.picksCap);
    this.save();
    return this.accountFor(pick.host, pick.path);
  }

  public accountFor(host: string, path: string): number | null {
    const repository: AzureRepository | null = AzureRepository.parse(host, path);
    if (Object.isNull(repository))
      return null;
    const inOrganization: readonly number[] = this.signedInTo(repository.organization);
    const pick: number | undefined = this.picks.find(t => AzureAccounts.isSameRepository(t, host, path))?.account;
    return !Object.isUndefined(pick) && inOrganization.includes(pick) ? pick : inOrganization[0] ?? null;
  }

  public accountIn(organization: string, host: string | null = null, path: string | null = null): number | null {
    const inOrganization: readonly number[] = this.signedInTo(organization);
    const picked: number | undefined = !Object.isNull(host) && !Object.isNull(path) && !Object.isNull(AzureRepository.parse(host, path))
      ? this.picks.find(t => AzureAccounts.isSameRepository(t, host, path))?.account
      : this.picks.findLast(t => Resources.isSameOrganization(AzureRepository.parse(t.host, t.path)?.organization ?? Resources.emptyText, organization))?.account;
    return !Object.isUndefined(picked) && inOrganization.includes(picked) ? picked : inOrganization[0] ?? null;
  }

  public tokenFor(organization: string, host: string | null = null, path: string | null = null): AzureCredential | null {
    const id: number | null = this.accountIn(organization, host, path);
    return Object.isNull(id) ? null : this.signInOf(id).token;
  }

  public holds(token: AzureCredential): boolean {
    return [...this.entries.values()].some(t => t.token === token);
  }

  public async refusedAsync(token: AzureCredential): Promise<void> {
    await Promise.all([...this.entries.values()].map(t => t.refusedAsync(token)));
  }

  public async readyAsync(): Promise<void> {
    await Promise.all([...this.entries.values()].map(t => t.readyAsync()));
  }

  public dispose(): void {
    this.stopped = true;
    this.unfollowWindows?.();
    this.unfollowWindows = null;
    for (const signIn of this.entries.values())
      signIn.dispose();
  }

  private signedInTo(organization: string): readonly number[] {
    return [...this.entries].filter(([, signIn]) => !Object.isNull(signIn.organization) && Resources.isSameOrganization(signIn.organization, organization))
      .map(([id]) => id);
  }

  private make(id: number): AzureSignIn {
    const first: boolean = id === AzureAccounts.firstId;
    return new AzureSignIn(this.api, this.flow, this.secrets, this.appWindows, this.log, t => this.onChanged(id, t),
      first ? Resources.signInSecret : Resources.formatAccountSecret(id), first ? Resources.microsoftSignInSecret : Resources.formatMicrosoftAccountSecret(id),
      first ? this.indexAnswered.promise : null);
  }

  private onChanged(id: number, signIn: HostSignIn): void {
    const twin: number | undefined = this.twinOf(id, signIn);
    if (!Object.isUndefined(twin)) {
      this.drop(twin);
      if (twin === id)
        return;
    }
    if (id !== AzureAccounts.firstId && signIn.state === SignInState.SignedOut && !this.signInOf(id).keptUnreadable
      && (Object.isNull(signIn.failure) || signIn.failure === SignInFailure.AlreadyKept))
      this.leave(id);
    this.publish(id, signIn);
  }

  private publish(id: number, signIn: HostSignIn): void {
    this.save();
    this.changed(id, signIn);
  }

  private twinOf(id: number, signIn: HostSignIn): number | undefined {
    const key: string | null = AzureAccounts.keyOfAccount(signIn, this.signInOf(id).place);
    const other: number | undefined = Object.isNull(key) ? undefined
      : [...this.entries].find(([t, u]) => t !== id && AzureAccounts.keyOfAccount(u.current, u.place) === key)?.[0];
    if (Object.isUndefined(other))
      return undefined;
    return id === AzureAccounts.firstId ? other : id;
  }

  private drop(id: number): void {
    const signIn: AzureSignIn = this.signInOf(id);
    this.log.write(Resources.accountAlreadyKept);
    const dropped: Promise<void> = Promise.resolve().then(() => signIn.alreadyKeptAsync()).catch((error: unknown) =>
      this.log.write(Resources.formatSignInBroken(String(error)))).finally(() => this.dropping.delete(id));
    this.dropping.set(id, dropped);
  }

  private leave(id: number): void {
    this.signInOf(id).dispose();
    this.entries.delete(id);
    this.picks = this.picks.filter(t => t.account !== id);
  }

  private async restoreAddedAsync(): Promise<void> {
    let restored: Promise<void> = Promise.resolve();
    this.reading = this.readKeptAsync();
    try {
      restored = this.restoreKeptAsync(await this.reading);
    }
    finally {
      if (Object.isNull(this.unfollowWindows))
        this.indexAnswered.resolve();
    }
    await restored;
  }

  private async restoreKeptAsync(kept: KeptAccounts | null): Promise<void> {
    if (Object.isNull(kept) || this.stopped)
      return;
    for (const account of kept.accounts) {
      if (!this.entries.has(account.id))
        this.entries.set(account.id, this.make(account.id));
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
      if (id !== AzureAccounts.firstId && (!Object.isNull(login) || signIn.keptUnreadable))
        accounts.push(new KeptAccount(id, signIn.organization, login));
    }
    const value: string = JSON.stringify(new KeptAccounts(accounts, this.picks).toJson());
    if (this.stopped || !this.isIndexRead || [...this.entries.values()].some(t => t.current.state === SignInState.Restoring))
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

  private static keyOfAccount(signIn: HostSignIn, place: string | null): string | null {
    return Object.isNull(signIn.account) ? null : [place, signIn.account.login.toLowerCase()].join(Resources.pathSeparator);
  }

  private static isSameRepository(pick: AccountPick, host: string, path: string): boolean {
    return pick.host.toLowerCase() === host.toLowerCase() && pick.path.toLowerCase() === path.toLowerCase();
  }
}
