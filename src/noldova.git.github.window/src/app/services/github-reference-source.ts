/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, type Signal, type WritableSignal, signal } from "@angular/core";

import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { CheckState, type HostAccountList, HostActivityReference, HostBranch, HostCommit, HostItem, type HostReference, HostRun, HostSignIn, ReferenceKind,
  ReferenceState, SignInState } from "@noldova/git.hosting.protocol";
import { GitFolderParams, GitNames, GitStatus } from "@noldova/git.protocol";
import type { ILinkReferenceSource, LinkReference, LinkReferenceMatch } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import type { IGitHubHome } from "../interfaces/i-github-home.ts";
import type { GitHubHome } from "../models/github-home.ts";
import type { GitHubLook } from "../models/github-look.ts";
import type { GitHubReferenceLink } from "../models/github-reference-link.ts";
import { GitHubReferenceRead } from "../models/github-reference-read.ts";
import { GitHubAccountList } from "./github-account-list.ts";
import { GitHubHomeReferences } from "./github-home-references.ts";
import { GitHubLooks } from "./github-looks.ts";
import { GitHubReferenceLinks } from "./github-reference-links.ts";
import { GitHubReferenceLooks } from "./github-reference-looks.ts";
import { GitHubReferenceRenewal } from "./github-reference-renewal.ts";

export class GitHubReferenceSource implements ILinkReferenceSource {
  private static readonly sources: WeakMap<IWindowPartContext, GitHubReferenceSource> = new WeakMap();
  private static readonly noHome: Signal<GitHubHome | null> = signal(null).asReadonly();

  private readonly context: IWindowPartContext;
  private readonly reads: Map<string, GitHubReferenceRead> = new Map();
  private readonly waiting: GitHubReferenceRead[] = [];
  private readonly homes: Map<string, IGitHubHome> = new Map();
  private readonly homeReaders: Map<string, GitHubHomeReferences> = new Map();
  private readonly homeReads: Map<string, number> = new Map();
  private readonly stopListening: readonly (() => void)[];
  private readonly renewal: GitHubReferenceRenewal;
  private places: ReadonlyMap<string, boolean> = new Map();
  private running: number = 0;
  private signedIn: boolean = false;
  private heard: number = 0;
  private homeRead: number = 0;

  private constructor(context: IWindowPartContext) {
    this.context = context;
    this.stopListening = [
      context.onEvent(GitHubNames.signInChangedEvent, t => this.follow(HostSignIn.fromJson(t).state)),
      context.onDependencyChanged((moduleId, isActive) => {
        if (moduleId === GitNames.moduleId)
          this.followGit(isActive);
        if (moduleId !== GitHubNames.moduleId)
          return;
        if (isActive)
          void this.readSignInAsync();
        else
          this.follow(SignInState.SignedOut);
      })
    ];
    this.renewal = new GitHubReferenceRenewal(context, this.reads);
    void this.readSignInAsync();
    this.followAccounts(GitHubAccountList.of(context)());
  }

  public static register(context: IWindowPartContext): GitHubReferenceSource {
    const source = new GitHubReferenceSource(context);
    GitHubReferenceSource.sources.set(context, source);
    return source;
  }

  public static of(context: IWindowPartContext): GitHubReferenceSource | null {
    return GitHubReferenceSource.sources.get(context) ?? null;
  }

  public static release(context: IWindowPartContext): void {
    GitHubReferenceSource.sources.get(context)?.stop();
    GitHubReferenceSource.sources.delete(context);
  }

  public find(url: string): Signal<LinkReference | null> | null {
    const link = GitHubReferenceLinks.ofAnyServer(url);
    if (Object.isNull(link))
      return null;
    const known = this.reads.get(link.key);
    if (!Object.isUndefined(known)) {
      this.reads.delete(link.key);
      this.reads.set(link.key, known);
      return known.item;
    }
    const isSignedIn: boolean = this.isSignedIn(link.reference.place);
    const read = new GitHubReferenceRead(link.reference, GitHubReferenceSource.pendingOf(link), isSignedIn);
    this.reads.set(link.key, read);
    this.forgetOldest();
    if (isSignedIn)
      this.queue(read);
    return read.item;
  }

  public findText(text: string): readonly LinkReferenceMatch[] {
    return GitHubReferenceLinks.inText(text);
  }

  public homeOf(folder: string | null): Signal<GitHubHome | null> {
    if (Object.isNull(folder))
      return GitHubReferenceSource.noHome;
    return this.homeFor(folder).shown;
  }

  public knownHomeOf(folder: string): GitHubHome | null | undefined {
    return this.homeFor(folder).read();
  }

  public readHomeAgain(folder: string | null): void {
    if (Object.isNull(folder))
      return;
    const home = this.homes.get(folder);
    if (!Object.isUndefined(home) && !this.homeReads.has(folder))
      void this.readHomeAsync(folder, home.read);
  }

  public readerFor(home: GitHubHome | null): ILinkReferenceSource {
    if (Object.isNull(home))
      return this;
    const known = this.homeReaders.get(home.key);
    if (!Object.isUndefined(known))
      return known;
    const reader = new GitHubHomeReferences(this, home);
    this.homeReaders.set(home.key, reader);
    return reader;
  }

  public followAccounts(list: HostAccountList | null): void {
    const before: ReadonlyMap<string, boolean> = this.places;
    const accounts = list?.accounts ?? [];
    const names: ReadonlySet<string> = new Set(accounts.flatMap(t => Object.isNull(t.place) ? [] : [t.place]));
    this.places = new Map([...names].map(place => {
      const states: readonly SignInState[] = accounts.filter(t => t.place === place).map(t => t.signIn.state);
      const isWaiting: boolean = !states.includes(SignInState.SignedIn) && states.includes(SignInState.Waiting);
      return [place, isWaiting ? before.get(place) === true : states.includes(SignInState.SignedIn)];
    }));
    for (const place of new Set([...before.keys(), ...names]))
      if ((before.get(place) === true) !== this.isSignedIn(place))
        this.followPlace(place, this.isSignedIn(place));
    if (before.size !== names.size || [...names].some(t => !before.has(t)))
      this.readHomesAgain();
  }

  private static pendingOf(link: GitHubReferenceLink): LinkReference | null {
    const look = GitHubReferenceSource.pendingLookOf(link.kind);
    return Object.isNull(look) ? null : GitHubReferenceLooks.pendingOf(link, look);
  }

  private static pendingLookOf(kind: ReferenceKind): GitHubLook | null {
    if (kind === ReferenceKind.Commit)
      return GitHubLooks.commit;
    return kind === ReferenceKind.Run ? GitHubLooks.ofRun(CheckState.Queued) : GitHubLooks.of(kind, ReferenceState.Open);
  }

  private follow(state: SignInState): void {
    if (state === SignInState.Waiting)
      return;
    this.heard++;
    this.signedIn = state === SignInState.SignedIn;
    this.followPlace(null, this.signedIn);
  }

  private followPlace(place: string | null, isSignedIn: boolean): void {
    const others: readonly GitHubReferenceRead[] = this.waiting.filter(t => t.reference.place !== place);
    this.waiting.splice(0, this.waiting.length, ...others);
    for (const read of [...this.reads.values()].filter(t => t.reference.place === place)) {
      if (isSignedIn) {
        read.showPending();
        this.queue(read);
      }
      else
        read.stop();
    }
  }

  private isSignedIn(place: string | null): boolean {
    return Object.isNull(place) ? this.signedIn : this.places.get(place) === true;
  }

  private readHomesAgain(): void {
    this.homeReads.clear();
    for (const [folder, home] of this.homes)
      void this.readHomeAsync(folder, home.read);
  }

  private followGit(isActive: boolean): void {
    this.homeReads.clear();
    for (const [folder, home] of this.homes) {
      if (isActive)
        void this.readHomeAsync(folder, home.read);
      else
        home.read.set(null);
    }
  }

  private homeFor(folder: string): IGitHubHome {
    const known = this.homes.get(folder);
    if (!Object.isUndefined(known))
      return known;
    const read = signal<GitHubHome | null | undefined>(undefined);
    const home: IGitHubHome = { read, shown: computed(() => read() ?? null) };
    this.homes.set(folder, home);
    void this.readHomeAsync(folder, read);
    return home;
  }

  private async readHomeAsync(folder: string, home: WritableSignal<GitHubHome | null | undefined>): Promise<void> {
    const read = ++this.homeRead;
    this.homeReads.set(folder, read);
    const path = await this.readRemotePathAsync(folder).catch(() => null);
    if (this.homeReads.get(folder) !== read)
      return;
    this.homeReads.delete(folder);
    home.set(path);
  }

  private async readRemotePathAsync(folder: string): Promise<GitHubHome | null> {
    const status = await this.context.requestAsync(GitNames.statusMethod, new GitFolderParams(folder).toJson());
    return GitHubReferenceLinks.homeOf(GitStatus.fromJson(status).remote, new Set(this.places.keys()));
  }

  private async readSignInAsync(): Promise<void> {
    const heard = ++this.heard;
    const state = await this.context.requestAsync(GitHubNames.readSignInMethod, null).then(t => HostSignIn.fromJson(t).state).catch(() => SignInState.SignedOut);
    if (heard === this.heard)
      this.follow(state);
  }

  private stop(): void {
    for (const unfollow of this.stopListening)
      unfollow();
    this.renewal.stop();
    this.follow(SignInState.SignedOut);
    this.reads.clear();
  }

  private forgetOldest(): void {
    const oldest = this.reads.size > Resources.gitHubReferenceMemoryLimit ? this.reads.keys().next() : null;
    if (!Object.isNull(oldest) && oldest.done !== true)
      this.reads.delete(oldest.value);
  }

  private queue(read: GitHubReferenceRead): void {
    const attempt = read.start();
    if (this.running < Resources.gitHubReferenceReadLimit)
      void this.readAsync(read, attempt);
    else
      this.waiting.push(read);
  }

  private async readAsync(read: GitHubReferenceRead, attempt: number): Promise<void> {
    this.running++;
    try {
      read.show(attempt, await this.readAnswerAsync(read.reference));
    }
    catch (error) {
      if (read.show(attempt, null))
        this.context.log(Resources.formatGitHubReferenceReadFailed(error instanceof Error ? error.name : typeof error));
    }
    finally {
      this.running--;
      this.next();
    }
  }

  private async readAnswerAsync(reference: HostReference | HostActivityReference): Promise<HostItem | HostRun | HostCommit | HostBranch | null> {
    if (!(reference instanceof HostActivityReference)) {
      const item = await this.context.requestAsync(GitHubNames.readReferenceMethod, reference.toJson());
      return Object.isNull(item) ? null : HostItem.fromJson(item);
    }
    if (reference.kind === ReferenceKind.Commit) {
      const commit = await this.context.requestAsync(GitHubNames.readCommitMethod, reference.toJson());
      return Object.isNull(commit) ? null : HostCommit.fromJson(commit);
    }
    if (reference.kind === ReferenceKind.Branch) {
      const branch = await this.context.requestAsync(GitHubNames.readBranchMethod, reference.toJson());
      return Object.isNull(branch) ? null : HostBranch.fromJson(branch);
    }
    const run = await this.context.requestAsync(GitHubNames.readRunMethod, reference.toJson());
    return Object.isNull(run) ? null : HostRun.fromJson(run);
  }

  private next(): void {
    const read = this.waiting.shift();
    if (!Object.isUndefined(read))
      void this.readAsync(read, read.start());
  }
}
