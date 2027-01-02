/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CdkVirtualScrollViewport, ScrollingModule } from "@angular/cdk/scrolling";
import {
  afterNextRender, Component, computed, DestroyRef, effect, ElementRef, ErrorHandler, inject, Injector, input, type InputSignal, signal, type Signal, untracked,
  viewChild, type WritableSignal
} from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, LinkPlace, TimeFormatService, WindowPartTokens } from "@noldova/desktop.window";
import { FailureCode, type GitCommitPaths, type GitGraph, type GitGraphCommit, type GitPrediction, type GitRepositoryScan, type GitStatus, PredictionAction } from "@noldova/git.protocol";
import {
  ButtonComponent, ButtonVariant, DialogService, MenuComponent, MenuItemComponent, MenuSeparatorComponent, MenuTriggerDirective, ToolbarButtonComponent, ToolbarDirective, ToolbarItemDirective, TooltipDirective
} from "@noldova/ui.components.angular";

import { GitHistoryAction } from "../../enums/git-history-action.ts";
import { GitPart } from "../../enums/git-part.ts";
import { GitBranchDrop } from "../../models/git-branch-drop.ts";

import { GitBranchView } from "../../models/git-branch-view.ts";
import { GitChipDrag } from "../../models/git-chip-drag.ts";
import { GitCommitView } from "../../models/git-commit-view.ts";
import type { GitFolderLook } from "../../models/git-folder-look.ts";
import type { GitHistoryAsk } from "../../models/git-history-ask.ts";
import { GitHistoryToolbar } from "../../models/git-history-toolbar.ts";
import { GitCommitDetails } from "../../services/git-commit-details.ts";
import type { GitDetailView } from "../../services/git-detail-view.ts";
import { GitFolder } from "../../services/git-folder.ts";
import { GitPullRequests } from "../../services/git-pull-requests.ts";
import { GitHistoryAsks } from "../../services/git-history-asks.ts";
import { GitNewBranch } from "../../services/git-new-branch.ts";
import { GitPendingSwitch } from "../../services/git-pending-switch.ts";
import { GitRecentRepositories } from "../../services/git-recent-repositories.ts";
import { GitRepositoryScans } from "../../services/git-repository-scans.ts";
import { GitFolderLooks } from "../../services/git-folder-looks.ts";
import { GitFolderWatch } from "../../services/git-folder-watch.ts";
import { FocusKeeper } from "../../services/focus-keeper.ts";
import { GitRebaseTarget, GitRebasing } from "../../services/git-rebasing.ts";
import { GitRowSize } from "../../services/git-row-size.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitHistoryRows } from "../../services/git-history-rows.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitViewOptions } from "../../services/git-view-options.ts";
import { GitViewing } from "../../services/git-viewing.ts";
import type { GitGraphLine } from "../../models/git-graph-line.ts";
import { GitWriteTarget } from "../../models/git-write-target.ts";
import type { GitHistoryRow } from "../../models/git-history-row.ts";
import { GitPushLabel } from "../../models/git-push-label.ts";
import type { GitRefChip } from "../../models/git-ref-chip.ts";
import { GitActionNotices } from "../../services/git-action-notices.ts";
import { GitAvatars } from "../../services/git-avatars.ts";
import { Resources } from "../../../resources.ts";
import { GitBranchDropComponent } from "../git-branch-drop/git-branch-drop.component.ts";
import { GitReferenceTextComponent } from "../git-reference-text/git-reference-text.component.ts";
import { GitSwitchMergeDialogComponent } from "../git-switch-merge-dialog/git-switch-merge-dialog.component.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

interface DroppedBranch {
  readonly drop: GitBranchDrop;
  readonly target: GitWriteTarget;
  readonly prediction: GitPrediction | null;
  readonly checking: boolean;
  readonly request: string | null;
  readonly left: number;
  readonly top: number;
}

@Component({
  selector: "nol-git-history",
  imports: [
    ButtonComponent, GitBranchDropComponent, GitReferenceTextComponent, GitShowDetailsComponent, MenuComponent, MenuItemComponent, MenuSeparatorComponent, MenuTriggerDirective, ScrollingModule, ToolbarButtonComponent, ToolbarDirective,
    ToolbarItemDirective, TooltipDirective
  ],
  host: { "[style.--graph-width]": "graphWidth()", "[style.--git-history-scrollbar]": "scrollbarWidth()" },
  templateUrl: "./git-history.component.html",
  styleUrl: "./git-history.component.css"
})
export class GitHistoryComponent {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly notices: GitActionNotices = new GitActionNotices(this.context, Resources.gitModule);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly watch: GitFolderWatch = new GitFolderWatch(this.client);
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly commits: WritableSignal<readonly GitGraphCommit[]> = signal<readonly GitGraphCommit[]>([]);
  private readonly loaded: WritableSignal<boolean> = signal(false);
  protected readonly hasMore: WritableSignal<boolean> = signal(false);
  private readonly status: WritableSignal<GitStatus | null> = signal<GitStatus | null>(null);
  private readonly held: WritableSignal<string | null> = signal<string | null>(null);
  private readonly paths: WritableSignal<ReadonlyMap<string, readonly string[]>> = signal<ReadonlyMap<string, readonly string[]>>(new Map());
  private pathsAsked: Set<string> = new Set();
  private pathsMissed: Set<string> = new Set();
  private readonly viewport: Signal<CdkVirtualScrollViewport> = viewChild.required(CdkVirtualScrollViewport);
  private readonly scroller: Signal<CdkVirtualScrollViewport | undefined> = viewChild(CdkVirtualScrollViewport);
  private readonly scrollbar: WritableSignal<number> = signal(0);
  protected readonly scrollbarWidth: Signal<string> = computed(() => `${String(this.scrollbar())}px`);
  private readonly row: Signal<ElementRef<HTMLElement>> = viewChild.required<ElementRef<HTMLElement>>("row");
  private readonly actions: Signal<ElementRef<HTMLElement>> = viewChild.required<ElementRef<HTMLElement>>("actions");
  private readonly field: Signal<ElementRef<HTMLElement>> = viewChild.required<ElementRef<HTMLElement>>("field");
  private readonly fitting: WritableSignal<number> = signal(Resources.historyToolbars.length);
  private readonly injector: Injector = inject(Injector);
  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly jumped: WritableSignal<GitBranchView | null> = signal<GitBranchView | null>(null);
  private dragged: GitChipDrag | null = null;
  private static lists = 0;
  private reading = 0;
  private remembered = false;
  private readonly offer = (folder: string, scan: GitRepositoryScan): void => GitRepositoryScans.offerAsTabs(this.dialogs, this.context, this.errors, folder, scan);
  protected readonly list: number = ++GitHistoryComponent.lists;
  protected readonly activeOption: Signal<string | null> = computed(() => {
    const at: number = this.rows().findIndex(t => t.id === this.selectedId());
    return at < 0 ? null : Resources.formatHistoryOptionId(this.list, at);
  });
  private isPaging = false;

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly failure: WritableSignal<GitShownFailure | null> = signal<GitShownFailure | null>(null);
  protected readonly notRepository: WritableSignal<GitFolderLook | null> = signal<GitFolderLook | null>(null);
  protected readonly foundIn = (look: GitFolderLook): GitRepositoryScan | null => GitRepositoryScans.foundIn(look);
  protected readonly notLoaded: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly busy: WritableSignal<boolean> = signal(false);
  protected readonly selectedId: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly dropped: WritableSignal<DroppedBranch | null> = signal<DroppedBranch | null>(null);
  protected readonly filter: WritableSignal<string> = signal("");
  protected readonly isWide: WritableSignal<boolean> = signal(true);
  protected readonly chipLimit: WritableSignal<number> = signal(Resources.rowChipLimit);
  protected readonly toolbars: Signal<typeof Resources.historyToolbars> = computed(() => Object.isNull(this.notRepository()) ? Resources.historyToolbars
    : Resources.historyToolbars.map(t => new GitHistoryToolbar(t.title, t.actions.filter(action => action === GitHistoryAction.Terminal))).filter(t => t.actions.length > 0));
  protected readonly shownToolbars: Signal<typeof Resources.historyToolbars> = computed(() => this.toolbars().slice(0, this.fitting()));
  protected readonly hiddenToolbars: Signal<typeof Resources.historyToolbars> = computed(() => this.toolbars().slice(this.fitting()));
  protected readonly rows: Signal<readonly GitHistoryRow[]> = computed(() =>
    GitHistoryRows.rowsOf(GitHistoryRows.switchedTo(this.commits(), this.held()),
      this.status()?.entries.length ?? 0, this.filter(), this.paths(), new Date(), this.dates));
  protected readonly lanes: Signal<number> = computed(() => Math.min(Resources.graphMaximumLanes, Math.max(1, ...this.rows().map(t => t.graph.width))));
  protected readonly graphPixels: Signal<number> = computed(() =>
    Math.max(Resources.graphMinimumPixels, Resources.graphLaneOffsetPixels * 2 + (this.lanes() - 1) * Resources.graphLanePixels));
  protected readonly graphWidth: Signal<string> = computed(() => `${this.graphPixels() / 16}rem`);
  protected readonly rowPixels: Signal<number> = new GitRowSize(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, inject(DestroyRef)).pixels;
  protected readonly isLoading: Signal<boolean> = computed(() => !this.loaded() && Object.isNull(this.failure()));
  protected readonly ahead: Signal<number> = computed(() => this.status()?.upstream?.ahead ?? 0);
  protected readonly writable: Signal<GitStatus | null> = computed(() => this.busy() ? null : this.status());

  public readonly instance: InputSignal<string> = input.required<string>();

  public constructor() {
    effect(onCleanup => {
      const folder: string = this.instance();
      untracked(() => {
        this.remembered = false;
        this.paths.set(new Map());
        this.pathsAsked = new Set();
        this.pathsMissed = new Set();
        this.leaveLook();
        void this.readAsync(folder);
        void this.watch.watchAsync(folder).catch((error: unknown) => this.report(error));
      });
      onCleanup(() => void this.watch.unwatchAsync(folder).catch((error: unknown) => this.report(error)));
    });
    effect(() => {
      const folder: string = this.instance();
      const branch: string | null = GitPendingSwitch.branchOf(folder);
      untracked(() => {
        if (!Object.isNull(branch))
          this.held.set(branch);
        else if (!Object.isNull(this.held()))
          void this.readAsync(folder);
      });
    });
    effect(() => {
      const folder: string = this.instance();
      const commits: readonly GitGraphCommit[] = this.commits();
      const known: ReadonlyMap<string, readonly string[]> = this.paths();
      if (this.filter().trim().length === 0)
        return;
      const skip: number = commits.findIndex(t => this.isUnread(known, t));
      if (skip < 0)
        return;
      const run: number = commits.slice(skip).findIndex(t => !this.isUnread(known, t));
      const ids: readonly string[] = commits.slice(skip, run < 0 ? undefined : skip + run).slice(0, Resources.graphReadLimit).map(t => t.commit.id);
      untracked(() => void this.readPathsAsync(folder, skip, ids));
    });
    effect(() => {
      const view: GitBranchView | null = GitViewing.branchOf(this.instance());
      const commits: readonly GitGraphCommit[] | null = this.loaded() ? this.commits() : null;
      untracked(() => this.jump(view, commits));
    });
    effect(() => {
      const ask: GitHistoryAsk | null = GitHistoryAsks.askedOf(this.instance());
      const commits: readonly GitGraphCommit[] | null = this.loaded() ? this.commits() : null;
      untracked(() => this.reveal(ask, commits));
    });
    effect(() => {
      const shown: GitCommitView | null = GitViewing.commitOf(this.instance());
      untracked(() => {
        if (Object.isNull(shown) && !Object.isNull(this.selectedId()))
          this.selectedId.set(Resources.changesId);
      });
    });
    const destroyed: DestroyRef = inject(DestroyRef);
    destroyed.onDestroy(FocusKeeper.keep(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement));
    destroyed.onDestroy(() => this.leaveLook());
    destroyed.onDestroy(this.client.onChanged(folder => {
      if (folder === this.instance())
        void this.readAsync(folder);
    }));
    const active: Signal<boolean> = inject(WindowPartTokens.activeDocument);
    destroyed.onDestroy(GitFolder.follow(this.instance, active));
    effect(() => {
      if (active() && GitViewOptions.takes(GitPart.Repository))
        untracked(() => this.context.showView(Resources.repositoryViewName));
    });
    if (GitViewOptions.takes(GitPart.Commit)) {
      const details: GitDetailView<GitCommitView> = GitCommitDetails.of(inject(WindowPartTokens.context));
      const chosen: Signal<GitCommitView | null> = computed(() => GitViewing.commitOf(this.instance()));
      const settled: Signal<boolean> = computed(() => {
        const view: GitBranchView | null = GitViewing.branchOf(this.instance());
        return !this.isLoading() && (Object.isNull(view) || view === this.jumped());
      });
      details.follow(chosen, active, inject(Injector), settled);
    }
    afterNextRender(() => {
      const row: HTMLElement = this.row().nativeElement;
      const observer: ResizeObserver = new ResizeObserver(() => this.fit(row));
      observer.observe(row);
      destroyed.onDestroy(() => observer.disconnect());
    });
    effect(onCleanup => {
      const viewport: CdkVirtualScrollViewport | undefined = this.scroller();
      if (Object.isUndefined(viewport)) {
        this.scrollbar.set(0);
        return;
      }
      const list: HTMLElement = viewport.elementRef.nativeElement;
      const observer: ResizeObserver = new ResizeObserver(() => {
        this.scrollbar.set(list.offsetWidth - list.clientWidth);
        // The viewport measures itself again only when the window's size changes, not when the pane's does.
        viewport.checkViewportSize();
      });
      observer.observe(list);
      onCleanup(() => observer.disconnect());
    });
  }

  protected readonly trackRow = (_index: number, row: GitHistoryRow): string => row.id;

  protected imageOf(row: GitHistoryRow): string | null {
    return GitAvatars.imageOf(this.instance(), row.graph.shown.email, row.graph.commit.id);
  }

  protected openFound(look: GitFolderLook, scan: GitRepositoryScan): void {
    void GitFolderLooks.offerKeptAsync(look, scan, this.client, this.offer);
  }

  protected async initAsync(look: GitFolderLook): Promise<void> {
    const folder: string = this.instance();
    try {
      if (!await GitFolderLooks.initAsync(look, this.client))
        return;
    }
    catch (error) {
      this.errors.handleError(error);
      return;
    }
    if (folder !== this.instance())
      return;
    void this.watch.watchAsync(folder).catch((error: unknown) => this.report(error));
    await this.readAsync(folder);
  }

  protected select(row: GitHistoryRow): void {
    this.notLoaded.set(null);
    GitViewing.branch.set(null);
    this.show(row.id);
    const shown: GitCommitView | null = GitViewing.commitOf(this.instance());
    if (!Object.isNull(shown) && GitViewOptions.takes(GitPart.Commit))
      GitCommitDetails.of(this.context).showInFront(shown);
    else if (!Object.isNull(shown))
      this.context.openDocument(Resources.commitDocumentName, shown.folder, Resources.formatCommitDocumentTitle(shown.folder, shown.commit.commit.id));
    else if (GitViewOptions.takes(GitPart.View))
      this.context.showView(Resources.viewName);
  }

  protected move(event: KeyboardEvent): void {
    const rows: readonly GitHistoryRow[] = this.rows();
    const at: number = rows.findIndex(t => t.id === this.selectedId());
    const step: number = event.key === Resources.arrowDownKey ? 1 : event.key === Resources.arrowUpKey ? -1 : 0;
    const next: GitHistoryRow | undefined = rows[Math.min(rows.length - 1, Math.max(0, at + step))];
    if (step === 0 || Object.isUndefined(next))
      return;
    event.preventDefault();
    GitViewing.branch.set(null);
    this.show(next.id);
    this.keepInView(rows.indexOf(next));
  }

  private keepInView(index: number): void {
    const viewport: CdkVirtualScrollViewport = this.viewport();
    const top: number = index * this.rowPixels();
    const bottom: number = top + this.rowPixels();
    const offset: number = viewport.measureScrollOffset();
    const size: number = viewport.elementRef.nativeElement.clientHeight;
    // The browser rounds an offset, so each one is whole and on the side that keeps the row's edge in sight.
    if (top < offset)
      viewport.scrollToOffset(Math.floor(top));
    else if (bottom > offset + size)
      viewport.scrollToOffset(Math.min(Math.floor(top), Math.ceil(bottom - size)));
    this.scrolled(index);
  }

  protected scrolled(index: number): void {
    if (this.hasMore() && !this.isPaging && index + Resources.graphLoadAhead >= this.rows().length)
      void this.pageAsync(this.instance());
  }

  // The text a wide button shows, which stays short, since the names of a branch and its remote can be long.
  protected labelOf(action: GitHistoryAction): string {
    return action === GitHistoryAction.Push ? Resources.formatPush(this.ahead()) : Resources.historyActionLabels[action];
  }

  protected nameOf(action: GitHistoryAction): string {
    return action === GitHistoryAction.Push ? GitPushLabel.of(this.status()) : Resources.historyActionLabels[action];
  }

  protected canRun(action: GitHistoryAction): boolean {
    if (action === GitHistoryAction.Terminal)
      return true;
    const status: GitStatus | null = this.writable();
    return !Object.isNull(status) && (action !== GitHistoryAction.Stash || status.entries.length > 0) &&
      (action !== GitHistoryAction.UndoCommit || Object.isNull(GitHistoryComponent.undoRefusalOf(status)));
  }

  // The tooltip says why Undo commit is unavailable; the main process still refuses it.
  protected tooltipOf(action: GitHistoryAction): string {
    const status: GitStatus | null = this.status();
    const refusal: string | null = action === GitHistoryAction.UndoCommit && !Object.isNull(status) ? GitHistoryComponent.undoRefusalOf(status) : null;
    return refusal ?? this.nameOf(action);
  }

  protected run(action: GitHistoryAction): void {
    if (action === GitHistoryAction.Terminal) {
      this.context.runCommandAsync(Resources.newTerminalCommand, { [Resources.terminalFolderArgument]: this.instance() })
        .catch((error: unknown) => this.errors.handleError(error));
      return;
    }
    if (action === GitHistoryAction.Branch) {
      void this.newBranchAsync();
      return;
    }
    void this.writeAsync(Resources.historyActionLabels[action], (folder, basedOn, target) => {
      if (action === GitHistoryAction.UndoCommit)
        return this.client.undoCommitAsync(folder, basedOn);
      if (action === GitHistoryAction.Fetch)
        return this.client.fetchAsync(folder, basedOn);
      if (action === GitHistoryAction.Stash)
        return this.client.stashAsync(folder, null, true, basedOn);
      return action === GitHistoryAction.Pull ? this.client.pullAsync(folder, basedOn) : this.client.pushAsync(folder, basedOn, null, target.seenRemote);
    });
  }

  protected moreTitle(chips: readonly GitRefChip[]): string {
    return Resources.formatMoreChipsTitle(chips.map(t => t.title));
  }

  protected dragBranch(chip: GitRefChip, row: GitHistoryRow): void {
    this.dragged = Object.isNull(chip.branch) ? null : new GitChipDrag(chip, row.chips, chip.branch, row.id);
  }

  protected overBranch(event: DragEvent, chip: GitRefChip): void {
    if (!Object.isNull(this.dragged) && !Object.isNull(chip.branch) && chip.branch !== this.dragged.branch)
      event.preventDefault();
  }

  protected dropBranch(event: DragEvent, chip: GitRefChip, row: GitHistoryRow): void {
    const dragged = this.dragged;
    this.dragged = null;
    const status = this.status();
    if (Object.isNull(dragged) || Object.isNull(chip.branch) || chip.branch === dragged.branch || Object.isNull(status))
      return;
    event.preventDefault();
    const drop = new GitBranchDrop(dragged.branch, dragged.id, chip.branch, row.id, status.branch, chip.isLocalBranch);
    const predicted = drop.predicted;
    const request: string | null = GitPullRequests.newPullRequestUrlOf(status.remote, dragged.chip, dragged.labels, chip);
    this.dropped.set({ drop, target: new GitWriteTarget(this.instance(), status), prediction: null, checking: !Object.isNull(predicted), request, left: event.clientX, top: event.clientY });
    if (!Object.isNull(predicted))
      void this.predictDropAsync(drop, predicted);
  }

  protected endDrag(): void {
    this.dragged = null;
  }

  protected mergeDropped({ drop, target }: DroppedBranch): void {
    this.dropped.set(null);
    if (!this.isDroppedOnShown(drop, target, Resources.mergeLabel))
      return;
    void this.writeAsync(Resources.mergeLabel, (folder, basedOn) => this.client.mergeAsync(folder, drop.sourceId, basedOn, target.seen), target, Resources.dropMovedMessage);
  }

  protected switchMergeDropped({ drop, target }: DroppedBranch): void {
    this.dropped.set(null);
    if (target.status.entries.length > 0) {
      this.fail(Resources.switchMergeLabel, Resources.formatSwitchMergeChanges(drop.target));
      return;
    }
    void target.askAsync(() => this.confirmSwitchMergeAsync(drop), confirmed => this.writeAsync(Resources.switchMergeLabel, async (folder, basedOn) => {
      // Held to the files too, since a switch would carry changed ones along.
      await this.client.switchBranchAsync(folder, drop.target, basedOn, drop.targetId);
      const switched: GitStatus = await this.client.statusAsync(folder);
      if (switched.repository !== target.status.repository || switched.branch !== drop.target)
        await this.notices.failAsync(Resources.switchMergeLabel, Resources.formatSwitchMergeRepositoryChanged(drop.target));
      else if (switched.head !== drop.targetId)
        await this.notices.failAsync(Resources.switchMergeLabel, Resources.formatSwitchMergeMoved(drop.target));
      else if (switched.entries.length > 0)
        await this.notices.failAsync(Resources.switchMergeLabel, Resources.formatSwitchMergeFilesChanged(drop.target));
      else
        await this.client.mergeAsync(folder, drop.sourceId, switched.fingerprint).catch(async (error: unknown) => {
          if (!GitHistoryComponent.isMoved(error))
            throw error;
          await this.notices.failAsync(Resources.switchMergeLabel, Resources.formatSwitchMergeRepositoryChanged(drop.target));
        });
    }, confirmed, Resources.dropMovedMessage));
  }

  // The rows and the status are read one after the other, so a commit made in between leaves the branch on a row it isn't at anymore.
  private isDroppedOnShown(drop: GitBranchDrop, target: GitWriteTarget, action: string): boolean {
    if (target.status.head === drop.targetId)
      return true;
    this.fail(action, Resources.dropMovedMessage);
    return false;
  }

  private static isMoved(error: unknown): boolean {
    return GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale;
  }

  private fail(action: string, message: string): void {
    void this.notices.failAsync(action, message).catch((error: unknown) => this.report(error));
  }

  private confirmSwitchMergeAsync(drop: GitBranchDrop): Promise<true | null> {
    const dialog = this.dialogs.open(GitSwitchMergeDialogComponent, ".cancel");
    dialog.componentRef?.setInput("drop", drop);
    return new Promise(resolve => {
      dialog.componentInstance?.answered.subscribe(isAccepted => {
        dialog.close();
        resolve(isAccepted ? true : null);
      });
    });
  }

  protected requestDropped(url: string): void {
    this.dropped.set(null);
    void this.context.openLinkAsync(url, { place: LinkPlace.System }).catch((error: unknown) => this.errors.handleError(error));
  }

  protected rebaseDropped(drop: GitBranchDrop): void {
    const folder: string = this.instance();
    this.dropped.set(null);
    GitRebasing.open(folder, new GitRebaseTarget(drop.targetId, drop.target));
    this.context.openDocument(Resources.rebaseDocumentName, folder, Resources.formatRebaseDocumentTitle(folder));
  }

  protected x(lane: number): number {
    return Resources.graphLaneOffsetPixels + lane * Resources.graphLanePixels;
  }

  protected path(line: GitGraphLine): string {
    const row: number = this.rowPixels();
    const [x1, y1] = [this.x(line.fromLane), line.fromMiddle ? row / 2 : 0];
    const [x2, y2] = [this.x(line.toLane), line.toMiddle ? row / 2 : row];
    if (x1 === x2)
      return `M${x1} ${y1}V${y2}`;
    const middle: number = (y1 + y2) / 2;
    return `M${x1} ${y1}C${x1} ${middle} ${x2} ${middle} ${x2} ${y2}`;
  }

  private show(id: string): void {
    const commit: GitGraphCommit | undefined = this.commits().find(t => t.commit.id === id);
    this.selectedId.set(id);
    if (Object.isUndefined(commit))
      GitViewing.showChanges(this.instance());
    else
      GitViewing.show(new GitCommitView(this.instance(), commit));
  }

  private jump(view: GitBranchView | null, commits: readonly GitGraphCommit[] | null): void {
    if (Object.isNull(view) || view === this.jumped() || Object.isNull(commits))
      return;
    const commit: GitGraphCommit | undefined = commits.find(t => view.isAt(t));
    if (Object.isUndefined(commit)) {
      if (!this.hasMore())
        this.jumped.set(view);
      else if (!this.isPaging)
        void this.pageAsync(view.folder);
      return;
    }
    this.jumped.set(view);
    this.showCentred(commit.commit.id);
  }

  private reveal(ask: GitHistoryAsk | null, commits: readonly GitGraphCommit[] | null): void {
    if (Object.isNull(ask) || Object.isNull(commits))
      return;
    GitHistoryAsks.take(ask);
    if (!commits.some(t => t.commit.id === ask.commitId)) {
      this.notLoaded.set(Resources.formatCommitNotLoaded(ask.commitId));
      return;
    }
    this.notLoaded.set(null);
    GitViewing.branch.set(null);
    this.showCentred(ask.commitId);
  }

  private showCentred(id: string): void {
    this.show(id);
    this.centre(id, Resources.centringRenders);
  }

  private centre(id: string, renders: number): void {
    afterNextRender(() => {
      const viewport: CdkVirtualScrollViewport = this.viewport();
      const rows: readonly GitHistoryRow[] = this.rows();
      if (viewport.elementRef.nativeElement.scrollHeight < Math.floor(rows.length * this.rowPixels())) {
        if (renders > 1)
          queueMicrotask(() => this.centre(id, renders - 1));
        return;
      }
      const index: number = rows.findIndex(t => t.id === id);
      const shown: number = Math.floor(viewport.getViewportSize() / this.rowPixels());
      viewport.scrollToIndex(Math.max(0, index - Math.floor(shown / 2)));
    }, { injector: this.injector });
  }

  private async readAsync(folder: string): Promise<void> {
    const reading: number = ++this.reading;
    const switched: boolean = Object.isNull(GitPendingSwitch.branchOf(folder));
    const limit: number = Math.min(Math.max(Resources.graphPageSize, this.commits().length), Resources.graphReadLimit);
    const status: Promise<GitStatus> = this.client.statusAsync(folder);
    void status.catch(() => undefined);
    try {
      const graph: GitGraph = await this.client.graphAsync(folder, limit, 0);
      if (reading !== this.reading)
        return;
      this.commits.set(graph.commits);
      this.loaded.set(true);
      this.hasMore.set(graph.truncated);
      this.failure.set(null);
      this.leaveLook();
      if (!this.remembered) {
        this.remembered = true;
        GitRecentRepositories.remember(folder);
      }
      if (switched)
        this.held.set(null);
      if (Object.isNull(this.selectedId()))
        this.selectedId.set(this.rows()[0]?.id ?? null);
      const read: GitStatus = await status;
      if (reading !== this.reading)
        return;
      this.status.set(read);
    }
    catch (error) {
      if (reading !== this.reading)
        return;
      if (switched)
        this.held.set(null);
      this.report(error);
      if (GitRuntimeClient.isNotRepository(error))
        this.lookBelow(folder);
      else if (GitRuntimeClient.isFailure(error))
        this.failure.set(GitShownFailure.of(error, folder, GitRuntimeClient.failureOf(error)?.message ?? Resources.historyFailed));
    }
  }

  private lookBelow(folder: string): void {
    if (Object.isNull(this.notRepository()))
      this.notRepository.set(GitFolderLooks.join(folder, this.client, this.offer, error => this.report(error), true));
  }

  private leaveLook(): void {
    const look: GitFolderLook | null = this.notRepository();
    if (!Object.isNull(look))
      GitFolderLooks.leave(look, this.offer);
    this.notRepository.set(null);
  }

  private isUnread(known: ReadonlyMap<string, readonly string[]>, commit: GitGraphCommit): boolean {
    return !known.has(commit.commit.id) && !this.pathsAsked.has(commit.commit.id);
  }

  private async readPathsAsync(folder: string, skip: number, ids: readonly string[]): Promise<void> {
    for (const id of ids)
      this.pathsAsked.add(id);
    const read: GitCommitPaths | null = await this.client.commitPathsAsync(folder, ids.length, skip).catch((error: unknown) => {
      this.report(error);
      return null;
    });
    if (folder !== this.instance())
      return;
    const known: Map<string, readonly string[]> = new Map(this.paths());
    for (const commit of read?.commits ?? [])
      known.set(commit.id, commit.paths);
    for (const id of ids.filter(t => !known.has(t)))
      this.markMissed(known, id, Object.isNull(read));
    this.paths.set(known);
  }

  private markMissed(known: Map<string, readonly string[]>, id: string, failed: boolean): void {
    if (failed || this.pathsMissed.has(id))
      known.set(id, []);
    else {
      this.pathsMissed.add(id);
      this.pathsAsked.delete(id);
    }
  }

  private async pageAsync(folder: string): Promise<void> {
    const reading: number = this.reading;
    const loaded: readonly GitGraphCommit[] = this.commits();
    this.isPaging = true;
    try {
      const graph: GitGraph = await this.client.graphAsync(folder, Resources.graphPageSize, loaded.length);
      if (reading !== this.reading)
        return;
      this.commits.set([...loaded, ...graph.commits]);
      this.hasMore.set(graph.truncated);
    }
    catch (error) {
      this.jumped.set(GitViewing.branchOf(folder));
      this.report(error);
    }
    finally {
      this.isPaging = false;
    }
  }

  private async newBranchAsync(): Promise<void> {
    await this.target()?.askAsync(t => GitNewBranch.askAsync(this.dialogs, Resources.formatHistoryTitle(t.folder)), (asked, name) =>
      this.writeAsync(Resources.historyActionLabels[GitHistoryAction.Branch], (folder, basedOn) => this.client.createBranchAsync(folder, name, basedOn, asked.seen), asked));
  }

  private target(): GitWriteTarget | null {
    return GitWriteTarget.of(this.instance(), this.writable());
  }

  private async failAsync(action: string, failed: GitShownFailure): Promise<void> {
    await this.notices.failAsync(action, failed.message, failed.actions).catch((posting: unknown) => this.report(posting));
  }

  // Runs an action, and posts what refused or failed it as an error notification titled by the action. A refusal since the repository moved says moved, when given.
  private async writeAsync(action: string, write: (folder: string, basedOn: string, target: GitWriteTarget) => Promise<void>,
    target: GitWriteTarget | null = this.target(), moved: string | null = null): Promise<void> {
    if (Object.isNull(target) || this.busy())
      return;
    this.busy.set(true);
    try {
      await write(target.folder, target.basedOn, target);
    }
    catch (error) {
      this.report(error);
      if (GitRuntimeClient.isFailure(error))
        await this.failAsync(action, GitShownFailure.of(error, target.folder, (GitHistoryComponent.isMoved(error) ? moved : null) ?? undefined));
    }
    finally {
      this.busy.set(false);
      void this.readAsync(this.instance());
    }
  }

  private fit(row: HTMLElement): void {
    const rem: number = parseFloat(getComputedStyle(row).fontSize);
    this.isWide.set(row.getBoundingClientRect().width >= Resources.historyLabelsRem * rem);
    this.chipLimit.set(row.getBoundingClientRect().width < Resources.historyOneChipRem * rem ? 1 : Resources.rowChipLimit);
    this.fitting.set(this.toolbars().length);
    afterNextRender(() => {
      const style: CSSStyleDeclaration = getComputedStyle(row);
      const end: number = row.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(getComputedStyle(this.field().nativeElement).minWidth)
        - Resources.historyToolbarGapRem * rem;
      const ends: readonly number[] = [...this.actions().nativeElement.querySelectorAll(".group")].map(t => t.getBoundingClientRect().right);
      this.fitting.set(ends.every(t => t <= end) ? ends.length : ends.filter(t => t <= end - Resources.historyMoreRem * rem).length);
    }, { injector: this.injector });
  }

  private async predictDropAsync(drop: GitBranchDrop, id: string): Promise<void> {
    let prediction: GitPrediction | null = null;
    try {
      prediction = await this.client.predictAsync(this.instance(), id, PredictionAction.Merge);
    }
    catch (error) {
      this.report(error);
    }
    const shown = this.dropped();
    if (!Object.isNull(shown) && shown.drop === drop)
      this.dropped.set({ ...shown, prediction, checking: false });
  }

  private report(error: unknown): void {
    if (!GitRuntimeClient.isFailure(error))
      this.errors.handleError(error);
  }

  // Why Undo commit can only be refused for this status, as the main process refuses it: before the first commit, or
  // while the last commit is already on the branch's upstream.
  private static undoRefusalOf(status: GitStatus): string | null {
    if (Object.isNull(status.head))
      return Resources.undoCommitNoCommitTitle;
    return !Object.isNull(status.upstream) && !status.upstream.gone && status.upstream.ahead === 0 ? Resources.undoCommitPushedTitle : null;
  }
}
