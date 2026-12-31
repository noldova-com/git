/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { Failure, FailureCode, type SecretFailureReason, SecretFailures } from "@noldova/desktop.protocol";
import { Fake, UnansweredCallException } from "@noldova/desktop.protocol/testing";
import { MethodFailureException } from "@noldova/desktop.runtime";
import type { FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";

import type { IGitHubTokens } from "../../src/interfaces/i-github-tokens.ts";
import { AccountChoice } from "../../src/models/account-choice.ts";
import type { RemoteUser } from "../../src/models/remote-user.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";

interface IHeldToken extends IGitHubTokens {
  readonly token: string | null;
}

export class FakeRequest {
  public readonly url: string;
  public readonly init: RequestInit;

  public constructor(url: string, init: RequestInit) {
    this.url = url;
    this.init = init;
  }

  public get body(): unknown {
    return JSON.parse(String(this.init.body));
  }

  public header(name: string): string | null {
    return new Headers(this.init.headers).get(name);
  }
}

export class FakeGitHub {
  private readonly answers: (() => Promise<Response>)[] = [];
  private readonly waiters: { readonly count: number; readonly resolve: () => void }[] = [];

  public readonly requests: FakeRequest[] = [];
  public readonly fetch = (url: string, init: RequestInit): Promise<Response> => {
    this.requests.push(new FakeRequest(url, init));
    for (const waiter of this.waiters.filter(t => t.count <= this.requests.length)) {
      this.waiters.splice(this.waiters.indexOf(waiter), 1);
      waiter.resolve();
    }
    const answer = this.answers.shift();
    if (Object.isUndefined(answer))
      return Promise.reject(new UnansweredCallException("fetch"));
    const signal = init.signal;
    return new Promise<Response>((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      answer().then(resolve, reject);
    });
  };

  public static json(body: unknown, status: number = 200, headers: Readonly<Record<string, string>> = {}): Response {
    return new Response(JSON.stringify(body), { status, headers });
  }

  public answer(...responses: Response[]): void {
    this.answers.push(...responses.map(t => () => Promise.resolve(t)));
  }

  public fail(error: Error): void {
    this.answers.push(() => Promise.reject(error));
  }

  public hold(): (response: Response) => void {
    let release: (response: Response) => void = () => undefined;
    const held = new Promise<Response>(resolve => {
      release = resolve;
    });
    this.answers.push(() => held);
    return release;
  }

  public askedAsync(count: number): Promise<void> {
    return this.requests.length >= count ? Promise.resolve() : new Promise<void>(resolve => {
      this.waiters.push({ count, resolve });
    });
  }

  public urls(): readonly string[] {
    return this.requests.map(t => t.url);
  }
}

export function linesOf(log: FakeModuleLog): readonly string[] {
  return log.callsOf("write").map(([message]) => String(message));
}

export class KeptSecrets {
  private readGate: Promise<void> | null = null;
  private keptGate: Promise<void> | null = null;
  private saveGate: Promise<void> | null = null;
  private removeGate: Promise<void> | null = null;
  private readonly saving: (() => void)[] = [];

  public readonly values: Map<string, string> = new Map();
  public readFailure: Error | null = null;
  public saveFailure: Error | null = null;
  public saveFailureName: string | null = null;
  public removeFailure: Error | null = null;

  public constructor(secrets: FakeModuleSecrets) {
    secrets.answer("saveAsync", (name, value) => this.saveAsync(name, value));
    secrets.answer("readAsync", name => this.readAsync(name));
    secrets.answer("removeAsync", name => this.removeAsync(name));
  }

  public static failure(reason: SecretFailureReason): MethodFailureException {
    return new MethodFailureException(new Failure(FailureCode.Unavailable, "The secret call failed.", SecretFailures.detailsOf(reason)));
  }

  public holdRead(): () => void {
    return KeptSecrets.gate(gate => {
      this.readGate = gate;
    });
  }

  public holdKeptReads(): () => void {
    return KeptSecrets.gate(gate => {
      this.keptGate = gate;
    });
  }

  public holdSave(): () => void {
    return KeptSecrets.gate(gate => {
      this.saveGate = gate;
    });
  }

  public savedAsync(): Promise<void> {
    return new Promise<void>(resolve => {
      this.saving.push(resolve);
    });
  }

  public holdRemove(): () => void {
    return KeptSecrets.gate(gate => {
      this.removeGate = gate;
    });
  }

  private async saveAsync(name: string, value: string): Promise<void> {
    const gate: Promise<void> | null = this.saveGate;
    this.saveGate = null;
    if (!this.failsSave(name))
      this.values.set(name, value);
    for (const saved of this.saving.splice(0))
      saved();
    await gate;
    if (!Object.isNull(this.saveFailure) && this.failsSave(name))
      throw this.saveFailure;
  }

  private failsSave(name: string): boolean {
    return !Object.isNull(this.saveFailure) && (Object.isNull(this.saveFailureName) || this.saveFailureName === name);
  }

  private async readAsync(name: string): Promise<string | null> {
    await (this.values.has(name) ? this.keptGate ?? this.readGate : this.readGate);
    if (!Object.isNull(this.readFailure))
      throw this.readFailure;
    return this.values.get(name) ?? null;
  }

  private async removeAsync(name: string): Promise<void> {
    await this.removeGate;
    if (!Object.isNull(this.removeFailure))
      throw this.removeFailure;
    this.values.delete(name);
  }

  private static gate(hold: (gate: Promise<void>) => void): () => void {
    let release: () => void = () => undefined;
    hold(new Promise<void>(resolve => {
      release = resolve;
    }));
    return release;
  }
}

export class FakeToken extends Fake<IHeldToken> implements IHeldToken {
  public readonly refusedAsync: IHeldToken["refusedAsync"] = (...args) => this.respondAsync("refusedAsync", args, this.answers.refusedAsync);

  public constructor(token: string | null = "gho_token") {
    super();
    this.answer("token", token);
    this.answer("refusedAsync", () => Promise.resolve());
  }

  public get token(): string | null {
    return this.propertyOf("token", this.answers.token);
  }

  private readonly chosen: Map<string, SignedInAccount> = new Map();
  private readonly gone: Set<string> = new Set();

  public readonly servers: Map<string, readonly SignedInAccount[]> = new Map();

  public readonly asked: string[] = [];
  public readonly users: string[] = [];
  public isRestoring: boolean = false;
  public restored: Promise<void> = Promise.resolve();

  public settledAsync(): Promise<void> {
    return this.restored;
  }

  public get signedIn(): readonly SignedInAccount[] {
    const token: string | null = this.token;
    return [...Object.isNull(token) ? [] : [new SignedInAccount(1, "octocat", token)], ...new Set(this.chosen.values())].filter(t => !this.gone.has(t.token));
  }

  public signedInOn(host: string): readonly SignedInAccount[] {
    const server: string = host.toLowerCase();
    return server === "github.com" ? this.signedIn : (this.servers.get(server) ?? []).filter(t => !this.gone.has(t.token));
  }

  public hostOf(account: number): string | null {
    if (this.signedIn.some(t => t.id === account))
      return "github.com";
    return [...this.servers].find(([, accounts]) => accounts.some(t => t.id === account))?.[0] ?? null;
  }

  public serves(host: string): boolean {
    const server: string = host.toLowerCase();
    return server === "github.com" || this.servers.has(server);
  }

  public choose(host: string, path: string, account: SignedInAccount): void {
    this.chosen.set(`${host} ${path}`, account);
  }

  public signOut(token: string): void {
    this.gone.add(token);
  }

  public tokenForAsync(host: string, path: string, _signal: AbortSignal, user: RemoteUser | null = null): Promise<string | null> {
    this.asked.push(`${host} ${path}`);
    this.users.push(Object.isNull(user) ? "none" : String(user.name));
    const token: string | null = host.toLowerCase() === "github.com" ? this.token : this.signedInOn(host)[0]?.token ?? null;
    return Promise.resolve(this.chosen.get(`${host} ${path}`)?.token ?? token);
  }

  public async chooseAsync(host: string, path: string, signal: AbortSignal): Promise<AccountChoice> {
    const token: string | null = await this.tokenForAsync(host, path, signal);
    return new AccountChoice(this.signedInOn(host).find(t => t.token === token)?.id ?? null, token, null, null);
  }

  public holds(token: string): boolean {
    return [...this.signedIn, ...[...this.servers.values()].flat()].some(t => t.token === token && !this.gone.has(t.token));
  }

  public get refused(): readonly string[] {
    return this.callsOf("refusedAsync").map(([token]) => String(token));
  }
}
