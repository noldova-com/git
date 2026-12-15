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
import { CheckState, type HostAccountList, HostActivityReference, HostCommit, type HostEventKey, HostEventKind, HostItem, HostReference, HostRun, HostSignIn, ReferenceKind,
  ReferenceState, SignInState } from "@noldova/git.hosting.protocol";
import { GitFolderParams, GitNames, GitStatus } from "@noldova/git.protocol";
import { GitNoticedRead, GitReadPace } from "@noldova/git.window";
import type { ILinkReferenceSource, LinkReference, LinkReferenceMatch } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import type { IGitHubHome } from "../interfaces/i-github-home.ts";
import type { GitHubHome } from "../models/github-home.ts";
import type { GitHubLook } from "../models/github-look.ts";
import { GitHubReferenceRead } from "../models/github-reference-read.ts";
import { GitHubAccountList } from "./github-account-list.ts";
import { GitHubHomeReferences } from "./github-home-references.ts";
import { GitHubLooks } from "./github-looks.ts";
import { GitHubReferenceLinks } from "./github-reference-links.ts";
import { GitHubReferenceLooks } from "./github-reference-looks.ts";

export class GitHubReferenceSource implements ILinkReferenceSource {
  private static readonly sources: WeakMap<IWindowPartContext, GitHubReferenceSource> = new WeakMap();
  private static readonly noHome: Signal<GitHubHome | null> = signal(null).asReadonly();

  private readonly context: IWindowPartContext;
  private readonly reads: Map<string, GitHubReferenceRead> = new Map();
  private readonly notices: Map<string, GitNoticedRead> = new Map();
  private readonly waiting: GitHubReferenceRead[] = [];
  private readonly homes: Map<string, IGitHubHome> = new Map();
  private readonly homeReaders: Map<string, GitHubHomeReferences> = new Map();
  private readonly homeReads: Map<string, number> = new Map();
  private readonly stopListening: readonly (() => void)[];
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
    const look = Object.isNull(link) ? null : GitHubReferenceSource.pendingLookOf(link.kind);
    if (Object.isNull(link) || Object.isNull(look))
      return null;
    const known = this.reads.get(link.key);
    if (!Object.isUndefined(known)) {
      this.reads.delete(link.key);
      this.reads.set(link.key, known);
      this.followNotices(link.key, known, true);
      return known.item;
    }
    const isSignedIn: boolean = this.isSignedIn(link.reference.place);
    const read = new GitHubReferenceRead(link.reference, GitHubReferenceLooks.pendingOf(link, look), isSignedIn);
    this.reads.set(link.key, read);
    this.forgetOldest();
    this.followNotices(link.key, read, false);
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
      if (isSignedIn)
        this.queue(read);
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
    this.follow(SignInState.SignedOut);
    for (const noticed of this.notices.values())
      noticed.stop();
    this.notices.clear();
    this.reads.clear();
  }

  private forgetOldest(): void {
    const oldest = this.reads.size > Resources.gitHubReferenceMemoryLimit ? this.reads.keys().next() : null;
    if (Object.isNull(oldest) || oldest.done === true)
      return;
    this.reads.delete(oldest.value);
    this.notices.get(oldest.value)?.stop();
    this.notices.delete(oldest.value);
  }

  private followNotices(key: string, read: GitHubReferenceRead, isKnown: boolean): void {
    const { reference } = read;
    const followed: GitNoticedRead | undefined = this.notices.get(key);
    if (!Object.isUndefined(followed)) {
      this.notices.delete(key);
      this.notices.set(key, followed);
      return;
    }
    if (!Object.isNull(reference.place) || reference instanceof HostActivityReference && reference.kind === ReferenceKind.Commit)
      return;
    const noticed = new GitNoticedRead(Resources.eventsHost, Resources.formatRepositoryPath(reference.owner, reference.repository), GitReadPace.item,
      t => GitHubReferenceSource.names(t, reference), isNamed => this.readNoticedAsync(read, isNamed));
    this.notices.set(key, noticed);
    noticed.start();
    if (isKnown && noticed.isCovered)
      noticed.covered(Resources.eventsHost, Resources.formatRepositoryPath(reference.owner, reference.repository));
    this.leaveOldest();
  }

  private leaveOldest(): void {
    const oldest = this.notices.size > Resources.gitHubReferenceFollowLimit ? this.notices.entries().next() : null;
    if (Object.isNull(oldest) || oldest.done === true)
      return;
    const [key, noticed] = oldest.value;
    noticed.stop();
    this.notices.delete(key);
  }

  private async readNoticedAsync(read: GitHubReferenceRead, isNamed: boolean): Promise<void> {
    if (this.isSignedIn(null) && (isNamed || read.canChange) && !this.waiting.includes(read))
      this.queue(read);
  }

  private static names(key: HostEventKey, reference: HostReference | HostActivityReference): boolean {
    if (reference instanceof HostActivityReference)
      return key.kind === HostEventKind.Run && key.run === reference.id;
    return key.kind === HostEventKind.Issue ? key.issue === reference.number
      : (key.kind === HostEventKind.PullRequest || key.kind === HostEventKind.Reviews) && key.pullRequest === reference.number;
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
      const { reference } = read;
      if (reference instanceof HostActivityReference)
        await this.readActivityAsync(read, attempt, reference);
      else
        await this.readItemAsync(read, attempt, reference);
    }
    catch (error) {
      if (read.fail(attempt))
        this.context.log(Resources.formatGitHubReferenceReadFailed(error instanceof Error ? error.name : typeof error));
    }
    finally {
      this.running--;
      this.next();
    }
  }

  private async readItemAsync(read: GitHubReferenceRead, attempt: number, reference: HostReference): Promise<void> {
    const answer = await this.context.requestAsync(GitHubNames.readReferenceMethod, reference.toJson());
    const item = Object.isNull(answer) ? null : HostItem.fromJson(answer);
    const look = Object.isNull(item) ? null : GitHubLooks.of(item.kind, item.state);
    read.show(attempt, Object.isNull(item) || Object.isNull(look) ? null : GitHubReferenceLooks.of(item, look), item?.state !== ReferenceState.Merged);
  }

  private async readActivityAsync(read: GitHubReferenceRead, attempt: number, reference: HostActivityReference): Promise<void> {
    if (reference.kind === ReferenceKind.Commit) {
      const answer = await this.context.requestAsync(GitHubNames.readCommitMethod, reference.toJson());
      read.show(attempt, Object.isNull(answer) ? null : GitHubReferenceLooks.ofCommit(HostCommit.fromJson(answer), GitHubLooks.commit), false);
      return;
    }
    const answer = await this.context.requestAsync(GitHubNames.readRunMethod, reference.toJson());
    const run = Object.isNull(answer) ? null : HostRun.fromJson(answer);
    read.show(attempt, Object.isNull(run) ? null : GitHubReferenceLooks.ofRun(run, GitHubLooks.ofRun(run.state)));
  }

  private next(): void {
    const read = this.waiting.shift();
    if (!Object.isUndefined(read))
      void this.readAsync(read, read.start());
  }
}
