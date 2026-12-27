/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, DestroyRef, effect, inject, input, type InputSignal, type OnInit, PendingTasks, type Signal,
  signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { AccountPick, BranchPullRequest, BranchQuery, CheckState, type HostAccountList, type HostCheck, HostSignIn, RepositoryAccount, RepositoryQuery,
  SignInState } from "@noldova/git.hosting.protocol";
import type { GitRemote } from "@noldova/git.protocol";
import { CheckPoll, GitActionNotices } from "@noldova/git.window";
import { ButtonComponent, ButtonVariant, IconButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective, SpinnerComponent, TooltipDirective }
  from "@noldova/ui.components.angular";

import { AccountReader } from "../../models/account-reader.ts";
import { AzureDevOpsRemote } from "../../models/azure-devops-remote.ts";
import { ShownPullRequest } from "../../models/shown-pull-request.ts";
import { SignInWait } from "../../models/sign-in-wait.ts";
import { WorkItemsPlace } from "../../models/work-items-place.ts";
import { Resources } from "../../../resources.ts";
import { AzureDevOpsAccountList } from "../../services/azure-devops-account-list.ts";
import { AzureDevOpsReferenceLinks } from "../../services/azure-devops-reference-links.ts";
import { SignInEvents } from "../../services/sign-in-events.ts";

@Component({
  selector: "nol-git-azure-devops-host-row",
  templateUrl: "./azure-devops-host-row.component.html",
  styleUrl: "./azure-devops-host-row.component.css",
  imports: [ButtonComponent, IconButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective, SpinnerComponent, TooltipDirective]
})
export class AzureDevOpsHostRowComponent implements OnInit {
  private static readonly WORST_FIRST: readonly CheckState[] = [CheckState.Failed, CheckState.Running, CheckState.Queued, CheckState.Succeeded,
    CheckState.Neutral];
  private readonly attempt: WritableSignal<number> = signal<number>(0);
  private shownQuery: BranchQuery | null = null;
  private signInEvents: number = 0;
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly notices: GitActionNotices = new GitActionNotices(this.context, Resources.azureDevOpsModule);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  private readonly tasks: PendingTasks = inject(PendingTasks);
  private readonly poll: CheckPoll = new CheckPoll();
  private readonly accounts: Signal<HostAccountList | null> = AzureDevOpsAccountList.of(this.context);
  private readonly query: Signal<BranchQuery | null> = computed(
    () => this.isSignedIn() ? AzureDevOpsHostRowComponent.queryOf(this.remote(), this.branch(), this.head()) : null,
    { equal: AzureDevOpsHostRowComponent.isSameQuery });

  protected readonly resources: typeof Resources = Resources;
  protected readonly wait: SignInWait = SignInWait.now();
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly states: typeof CheckState = CheckState;
  protected readonly signIn: WritableSignal<HostSignIn | null> = signal<HostSignIn | null>(null);
  protected readonly answer: WritableSignal<BranchPullRequest | null> = signal<BranchPullRequest | null>(null);
  protected readonly failure: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly failedLink: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly isReading: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly isBusy: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly reader: WritableSignal<RepositoryAccount | null> = signal<RepositoryAccount | null>(null);
  private readonly organization: Signal<string | null> = computed(() => AzureDevOpsReferenceLinks.homeOf(this.remote()));
  protected readonly readers: Signal<readonly AccountReader[]> = computed(() => {
    const organization: string | null = this.organization();
    const place: string | null = Object.isNull(organization) ? null : Resources.formatPlace(organization);
    return (this.accounts()?.accounts ?? []).flatMap(t => Object.isNull(t.signIn.account) || Object.isNull(place) || t.place !== place ? []
      : [new AccountReader(t.id, t.signIn.account.login)]);
  });
  protected readonly readerQuery: Signal<RepositoryQuery | null> = computed(() => {
    const remote: GitRemote = this.remote();
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    return this.readers().length < 2 || Object.isNull(remote.host) || Object.isNull(path) ? null : new RepositoryQuery(remote.host, path);
  }, { equal: (a, b) => a?.host === b?.host && a?.path === b?.path });
  protected readonly shownReader: Signal<AccountReader | null> = computed(() => this.readers().find(t => t.id === this.reader()?.account) ?? null);
  protected readonly isRestoring: Signal<boolean> = computed(() => this.signIn()?.state === SignInState.Restoring || AzureDevOpsAccountList.isRestoring(this.context));
  protected readonly isSignedIn: Signal<boolean> = computed(() => Object.isNull(this.accounts()) ? this.signIn()?.state === SignInState.SignedIn
    : this.readers().length > 0);
  protected readonly signedOutText: Signal<string> = computed(() => {
    const organization: string | null = this.organization();
    return Object.isNull(this.accounts()) || Object.isNull(organization) ? Resources.hostRowSignedOut : Resources.formatHostRowSignedOut(organization);
  });
  protected readonly shown: Signal<ShownPullRequest | null> = computed(() => {
    const answer: BranchPullRequest | null = this.answer();
    const pullRequest = answer?.pullRequest ?? null;
    return Object.isNull(answer) || Object.isNull(pullRequest) ? null : new ShownPullRequest(pullRequest, [...answer.checks]
      .sort((a, b) => AzureDevOpsHostRowComponent.WORST_FIRST.indexOf(a.state) - AzureDevOpsHostRowComponent.WORST_FIRST.indexOf(b.state)));
  });

  public readonly folder: InputSignal<string> = input.required<string>();
  public readonly branch: InputSignal<string | null> = input.required<string | null>();
  public readonly head: InputSignal<string | null> = input.required<string | null>();
  public readonly remote: InputSignal<GitRemote> = input.required<GitRemote>();
  protected readonly place: Signal<WorkItemsPlace | null> = computed(() => WorkItemsPlace.ofRemote(this.remote()));

  public constructor() {
    effect(onCleanup => {
      this.attempt();
      const query: BranchQuery | null = this.query();
      let isCurrent = true;
      onCleanup(() => {
        isCurrent = false;
        this.poll.stop();
      });
      untracked(() => {
        if (!AzureDevOpsHostRowComponent.isSameBranch(query, this.shownQuery))
          this.answer.set(null);
        this.shownQuery = query;
        this.isReading.set(!Object.isNull(query));
        if (Object.isNull(query))
          return;
        const fresh: BranchQuery = new BranchQuery(query.host, query.path, query.branch, query.headCommit, true);
        this.poll.follow(isFresh => this.readAsync(isFresh ? fresh : query, () => isCurrent), () => this.answer());
      });
    });
    effect(onCleanup => {
      this.readers();
      const query: RepositoryQuery | null = this.readerQuery();
      let isCurrent = true;
      onCleanup(() => {
        isCurrent = false;
      });
      untracked(() => {
        if (Object.isNull(query))
          this.reader.set(null);
        else
          void this.readReaderAsync(query, () => isCurrent);
      });
    });
  }

  public ngOnInit(): void {
    const unfollow = SignInEvents.follow(this.context, signIn => {
      this.signInEvents++;
      this.showSignIn(signIn);
    });
    this.destroyRef.onDestroy(unfollow);
    void this.readSignInAsync();
  }

  protected checkLabelOf(check: HostCheck): string {
    return Resources.checkLabels[check.state];
  }

  protected checkIconOf(check: HostCheck): string {
    return Resources.checkIcons[check.state];
  }

  protected titleOf(shown: ShownPullRequest): string {
    return Resources.formatPullRequestTitle(shown.pullRequest.reference.number, shown.pullRequest.title);
  }

  protected retry(): void {
    this.failure.set(null);
    if (Object.isNull(this.signIn()))
      void this.readSignInAsync();
    else
      this.attempt.update(t => t + 1);
  }

  protected openBoard(place: WorkItemsPlace, document: string, title: string): void {
    this.context.openDocument(document, Resources.formatWorkItemsInstance(place.organization, place.project, null), title);
  }

  protected async openAsync(url: string): Promise<void> {
    const done = this.tasks.add();
    this.failedLink.set(null);
    try {
      await this.context.openLinkAsync(url);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatLinkFailed(url, String(error)));
      this.failedLink.set(url);
    }
    finally {
      done();
    }
  }

  protected async pickAsync(query: RepositoryQuery, account: number): Promise<void> {
    const done = this.tasks.add();
    this.isBusy.set(true);
    try {
      const answer = RepositoryAccount.fromJson(await this.context.requestAsync(AzureDevOpsNames.pickAccountMethod,
        new AccountPick(query.host, query.path, account).toJson()));
      if (this.readerQuery() === query)
        this.showReader(answer);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.pickAccountMethod, String(error)));
      if (this.readerQuery() === query)
        await this.notices.failAsync(Resources.switchAccount, Resources.accountNotSwitched);
    }
    finally {
      this.isBusy.set(false);
      done();
    }
  }

  private async readReaderAsync(query: RepositoryQuery, isCurrent: () => boolean): Promise<void> {
    const done = this.tasks.add();
    try {
      const answer = RepositoryAccount.fromJson(await this.context.requestAsync(AzureDevOpsNames.readRepositoryAccountMethod, query.toJson()));
      if (isCurrent())
        this.showReader(answer);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readRepositoryAccountMethod, String(error)));
    }
    finally {
      done();
    }
  }

  private showReader(answer: RepositoryAccount): void {
    const shown: number | null = this.reader()?.account ?? null;
    this.reader.set(answer);
    if (!Object.isNull(shown) && shown !== answer.account)
      this.attempt.update(t => t + 1);
  }

  private async readAsync(query: BranchQuery, isCurrent: () => boolean): Promise<WindowException | null> {
    const done = this.tasks.add();
    if (!query.isFresh)
      this.failure.set(null);
    try {
      const answer = BranchPullRequest.fromJson(await this.context.requestAsync(AzureDevOpsNames.readBranchPullRequestMethod, query.toJson()));
      if (!isCurrent())
        return null;
      this.answer.set(answer);
      this.failure.set(null);
      return null;
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readBranchPullRequestMethod, String(error)));
      if (!isCurrent())
        return null;
      if (!query.isFresh || Object.isNull(this.answer()))
        this.failure.set(Resources.unanswered);
      return error;
    }
    finally {
      if (isCurrent())
        this.isReading.set(false);
      done();
    }
  }

  private async readSignInAsync(): Promise<void> {
    const done = this.tasks.add();
    const events: number = this.signInEvents;
    try {
      const answer = HostSignIn.fromJson(await this.context.requestAsync(AzureDevOpsNames.readSignInMethod, null));
      if (this.signInEvents === events)
        this.showSignIn(answer);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(AzureDevOpsNames.readSignInMethod, String(error)));
      this.failure.set(Resources.hostRowSignInUnanswered);
    }
    finally {
      done();
    }
  }

  private showSignIn(next: HostSignIn): void {
    if (next.state !== this.signIn()?.state) {
      this.failure.set(null);
      this.failedLink.set(null);
    }
    this.signIn.set(next);
  }

  private static queryOf(remote: GitRemote, branch: string | null, head: string | null): BranchQuery | null {
    const path: string | null = AzureDevOpsRemote.pathOf(remote);
    return Object.isNull(branch) || Object.isNull(remote.host) || Object.isNull(path) ? null : new BranchQuery(remote.host, path, branch, head);
  }

  private static isSameQuery(a: BranchQuery | null, b: BranchQuery | null): boolean {
    return AzureDevOpsHostRowComponent.isSameBranch(a, b) && a?.headCommit === b?.headCommit;
  }

  private static isSameBranch(a: BranchQuery | null, b: BranchQuery | null): boolean {
    return Object.isNull(a) || Object.isNull(b) ? a === b : a.host === b.host && a.path === b.path && a.branch === b.branch;
  }
}
