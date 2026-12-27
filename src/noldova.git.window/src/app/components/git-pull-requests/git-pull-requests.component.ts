/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, effect, ErrorHandler, inject, input, type InputSignal, linkedSignal, output, type OutputEmitterRef, signal, type Signal, untracked,
  type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, LinkPlace, TimeFormatService, WindowPartTokens } from "@noldova/desktop.window";
import type { GitRemote } from "@noldova/git.protocol";
import { ContextMenuTriggerDirective, MenuComponent, MenuItemComponent, MenuSeparatorComponent, SectionHeaderCaretPosition, SectionHeaderComponent,
  SectionHeaderDetailDirective } from "@noldova/ui.components.angular";

import { GitPullRequestsState } from "../../enums/git-pull-requests-state.ts";
import type { IGitPullRequests } from "../../interfaces/i-git-pull-requests.ts";
import type { GitPullRequestList } from "../../models/git-pull-request-list.ts";
import type { GitPullRequestRow } from "../../models/git-pull-request-row.ts";
import { GitPullRequests } from "../../services/git-pull-requests.ts";
import { SteadyRefresh } from "../../services/steady-refresh.ts";
import { Resources } from "../../../resources.ts";

@Component({
  selector: "nol-git-pull-requests",
  imports: [ContextMenuTriggerDirective, MenuComponent, MenuItemComponent, MenuSeparatorComponent, SectionHeaderComponent, SectionHeaderDetailDirective],
  templateUrl: "./git-pull-requests.component.html",
  styleUrl: "./git-pull-requests.component.css",
  host: { "(window:focus)": "refresh()" }
})
export class GitPullRequestsComponent {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly isPartShown: Signal<boolean> = inject(WindowPartTokens.shown);

  public readonly folder: InputSignal<string> = input.required<string>();
  public readonly remote: InputSignal<GitRemote> = input.required<GitRemote>();
  public readonly current: InputSignal<string | null> = input<string | null>(null);
  public readonly canSwitch: InputSignal<boolean> = input<boolean>(false);
  public readonly switchTo: OutputEmitterRef<string> = output<string>();

  protected readonly resources: typeof Resources = Resources;
  protected readonly states: typeof GitPullRequestsState = GitPullRequestsState;
  protected readonly isOpen: WritableSignal<boolean> = signal(true);
  protected readonly caretStart: SectionHeaderCaretPosition = SectionHeaderCaretPosition.Start;
  private readonly isListShown: Signal<boolean> = computed(() => this.isPartShown() && this.isOpen());
  private readonly shown: Signal<GitRemote> = computed(() => this.remote(), {
    equal: (a, b) => a.name === b.name && a.host === b.host && a.path === b.path && a.transport === b.transport
  });
  protected readonly host: Signal<IGitPullRequests | null> = computed(() => GitPullRequests.of(this.shown()));
  private readonly changes: Signal<number> = computed(() => this.attempt(() => this.host()?.changesOf?.(this.shown())() ?? 0, 0));
  protected readonly list: Signal<GitPullRequestList | null> = computed(() =>
    this.attempt(() => this.host()?.listFor(this.folder(), this.shown())() ?? null, null));
  protected readonly rows: Signal<readonly GitPullRequestRow[]> = computed(() => (this.list()?.rows ?? []).slice(0, Resources.shownPullRequests));

  private readonly limitedUntil: Signal<number> = computed(() => this.list()?.limitedUntil ?? 0);
  protected readonly isLimited: WritableSignal<boolean> = linkedSignal(() => this.limitedUntil() > Date.now());

  public constructor() {
    effect(() => {
      this.host();
      this.folder();
      this.shown();
      this.changes();
      untracked(() => this.refresh());
    });
    SteadyRefresh.follow(this.isListShown, () => this.refresh(true));
    effect(onCleanup => {
      if (!this.isLimited())
        return;
      const timer: ReturnType<typeof setTimeout> = setTimeout(() => this.endLimit(), this.limitedUntil() - Date.now());
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected limitedText(hostName: string, until: number): string {
    return Resources.formatRateLimited(hostName, this.dates.dateTime(until));
  }

  protected limitedNote(until: number): string {
    return Resources.formatRateLimitedNote(this.dates.time(until));
  }

  protected refresh(isQuiet: boolean = false): void {
    const host: IGitPullRequests | null = this.host();
    if (!Object.isNull(host))
      this.attempt(() => host.refresh(this.folder(), this.shown(), isQuiet), undefined);
  }

  protected toneOf(row: GitPullRequestRow): string {
    if (row.failing > 0)
      return "failed";
    if (row.pending > 0)
      return "pending";
    return row.passed > 0 ? "ok" : "none";
  }

  protected noteOf(row: GitPullRequestRow): string {
    return Resources.formatPullRequestNote(row.failing, row.pending, row.approvals, row.isDraft);
  }

  protected isShown(row: GitPullRequestRow): boolean {
    const host: IGitPullRequests | null = this.host();
    return !Object.isNull(host) && this.attempt(() => host.isShown?.(this.folder(), row) === true, false);
  }

  protected canSwitchTo(row: GitPullRequestRow): boolean {
    return this.canSwitch() && row.headBranch !== this.current() && !row.headBranch.includes(Resources.forkBranchMark);
  }

  protected open(row: GitPullRequestRow): void {
    const host: IGitPullRequests | null = this.host();
    if (!Object.isNull(host) && this.attempt(() => host.open?.(this.folder(), row) === true, false))
      return;
    this.openInBrowser(row);
  }

  protected openInBrowser(row: GitPullRequestRow): void {
    void this.context.openLinkAsync(row.url, { place: LinkPlace.System }).catch((error: unknown) => this.errors.handleError(error));
  }

  protected copyLink(row: GitPullRequestRow): void {
    navigator.clipboard.writeText(row.url).catch((error: unknown) => this.errors.handleError(error));
  }

  protected signIn(page: string): void {
    void this.context.runCommandAsync(Resources.openSettingsCommand, { [Resources.settingsPageArgument]: page }).catch((error: unknown) => this.errors.handleError(error));
  }

  private endLimit(): void {
    this.isLimited.set(false);
    if (this.isListShown() && document.hasFocus())
      this.refresh(true);
  }

  private attempt<T>(run: () => T, fallback: T): T {
    try {
      return run();
    }
    catch (error) {
      this.errors.handleError(error);
      return fallback;
    }
  }
}
