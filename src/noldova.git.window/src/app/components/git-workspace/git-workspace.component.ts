/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterRenderEffect, Component, computed, DestroyRef, effect, ElementRef, ErrorHandler, inject, Injector, input, type InputSignal, signal, type Signal, untracked, viewChild,
  type WritableSignal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import "@noldova/context.core";
import { type IWindowPartContext, LinkPlace, TimeFormatService, WindowPartTokens } from "@noldova/desktop.window";
import { type GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";
import { ButtonComponent, ButtonVariant, CheckboxComponent, DialogService, IconButtonComponent, MenuComponent, MenuItemComponent, MenuTriggerDirective, TextFieldComponent,
  ToolbarButtonComponent } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitAddKind } from "../../enums/git-add-kind.ts";
import { GitAgentState } from "../../enums/git-agent-state.ts";
import { GitWorkspaceColumn } from "../../enums/git-workspace-column.ts";
import { GitWorkspaceView } from "../../enums/git-workspace-view.ts";
import type { IGitWorkspaceAcrossPage } from "../../interfaces/i-git-workspace-across-page.ts";
import type { GitAgentRow } from "../../models/git-agent-row.ts";
import type { GitBulkResult } from "../../models/git-bulk-result.ts";
import type { GitBulkTarget } from "../../models/git-bulk-target.ts";
import type { GitPullRequestList } from "../../models/git-pull-request-list.ts";
import type { GitPullRequestRow } from "../../models/git-pull-request-row.ts";
import { GitReferencePart } from "../../models/git-reference-part.ts";
import type { GitRepositorySummary } from "../../models/git-repository-summary.ts";
import type { GitWorkspace } from "../../models/git-workspace.ts";
import { GitWorkspaceAcross } from "../../models/git-workspace-across.ts";
import { GitWorkspaceHeader } from "../../models/git-workspace-header.ts";
import { GitWorkspaceHost } from "../../models/git-workspace-host.ts";
import { GitWorkspaceOverview } from "../../models/git-workspace-overview.ts";
import type { GitWorkspaceReview } from "../../models/git-workspace-review.ts";
import type { GitWorkspaceReviews } from "../../models/git-workspace-reviews.ts";
import { GitWorkspaceRow } from "../../models/git-workspace-row.ts";
import { GitWorkspaceRun } from "../../models/git-workspace-run.ts";
import { GitWorkspaceSort } from "../../models/git-workspace-sort.ts";
import { GitWorkspaceSide } from "../../models/git-workspace-side.ts";
import { GitAddRequests } from "../../services/git-add-requests.ts";
import { GitAgents } from "../../services/git-agents.ts";
import type { GitDetailView } from "../../services/git-detail-view.ts";
import { GitPullRequests } from "../../services/git-pull-requests.ts";
import { GitRecentRepositories } from "../../services/git-recent-repositories.ts";
import { GitRepositoryScans } from "../../services/git-repository-scans.ts";
import { GitRepositorySummaries } from "../../services/git-repository-summaries.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitWorkspaceAcrossViews } from "../../services/git-workspace-across-views.ts";
import { GitWorkspaceBulk } from "../../services/git-workspace-bulk.ts";
import { GitWorkspacePages } from "../../services/git-workspace-pages.ts";
import { GitWorkspacePullRequests } from "../../services/git-workspace-pull-requests.ts";
import { GitWorkspaces } from "../../services/git-workspaces.ts";
import { GitWorkspaceSorts } from "../../services/git-workspace-sorts.ts";
import { GitWorkspaceSides } from "../../services/git-workspace-sides.ts";
import { SteadyRefresh } from "../../services/steady-refresh.ts";
import { GitBulkBranchDialogComponent } from "../git-bulk-branch-dialog/git-bulk-branch-dialog.component.ts";
import { GitCloneDialogComponent } from "../git-clone-dialog/git-clone-dialog.component.ts";
import { GitReferenceTextComponent } from "../git-reference-text/git-reference-text.component.ts";
import { GitVisibleDirective } from "./git-visible.directive.ts";
import { GitWorkspaceViewCount } from "../../models/git-workspace-view-count.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

@Component({
  selector: "nol-git-workspace",
  imports: [ButtonComponent, CheckboxComponent, FormsModule, GitReferenceTextComponent, GitShowDetailsComponent, GitVisibleDirective, IconButtonComponent, MenuComponent, MenuItemComponent,
    MenuTriggerDirective, TextFieldComponent, ToolbarButtonComponent],
  templateUrl: "./git-workspace.component.html",
  styleUrl: "./git-workspace.component.css"
})
export class GitWorkspaceComponent {
  public readonly instance: InputSignal<string> = input.required<string>();

  protected readonly resources: typeof Resources = Resources;
  protected readonly headers: readonly GitWorkspaceHeader[] = GitWorkspaceHeader.all;
  protected readonly addKinds: typeof GitAddKind = GitAddKind;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly around: typeof GitReferencePart.around = GitReferencePart.around;
  protected readonly filter: WritableSignal<string> = signal("");
  protected readonly selected: WritableSignal<ReadonlySet<string>> = signal<ReadonlySet<string>>(new Set());
  protected readonly isFetching: WritableSignal<boolean> = signal(false);
  protected readonly isWriting: WritableSignal<boolean> = signal(false);
  protected readonly isScanning: WritableSignal<boolean> = signal(false);
  protected readonly result: WritableSignal<readonly GitShownFailure[]> = signal<readonly GitShownFailure[]>([]);
  protected readonly renaming: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly workspace: Signal<GitWorkspace | null> = computed(() => GitWorkspaces.find(this.instance()));
  protected readonly title: Signal<string> = computed(() => this.workspace()?.name ?? Resources.dashboardTitle);
  protected readonly folders: Signal<readonly string[]> = computed(() => this.workspace()?.folders ?? GitRecentRepositories.opened());
  protected readonly chosen: Signal<ReadonlySet<string>> = computed(() => new Set(this.folders().filter(t => this.selected().has(t))));
  protected readonly allRows: Signal<readonly GitWorkspaceRow[]> = computed(() => {
    const kept: Map<string, GitWorkspaceRow> = new Map();
    for (const folder of this.folders())
      kept.set(folder, this.made.get(folder) ?? this.rowOf(folder));
    this.made = kept;
    return [...kept.values()];
  });
  protected readonly twins: Signal<ReadonlySet<string>> = computed(() => GitWorkspaceOverview.twinsOf(this.allRows()));
  protected readonly chosenRows: Signal<readonly GitWorkspaceRow[]> = computed(() => this.allRows().filter(t => this.chosen().has(t.folder)));
  protected readonly chosenBehind: Signal<readonly GitWorkspaceRow[]> = computed(() => GitWorkspaceOverview.behindOf(this.chosenRows()));
  private readonly chosenView: WritableSignal<GitWorkspaceView | null> = signal<GitWorkspaceView | null>(null);
  protected readonly view: Signal<GitWorkspaceView | null> = computed(() => {
    const view: GitWorkspaceView | null = this.chosenView();
    return this.views().some(t => t.view === view) ? view : null;
  });
  private readonly sortPage: Signal<string> = computed(() => this.workspace()?.id ?? Resources.openRepositoriesInstance);
  protected readonly sort: Signal<GitWorkspaceSort | null> = computed(() =>
    GitWorkspaceSorts.chosen().get(this.sortPage()) ?? (Object.isNull(this.workspace()) ? GitWorkspaceSort.byName : null));
  protected readonly rows: Signal<readonly GitWorkspaceRow[]> = computed(() => {
    const filter: string = this.filter().trim().toLowerCase();
    const view: GitWorkspaceView | null = this.view();
    const sort: GitWorkspaceSort | null = this.sort();
    return (Object.isNull(sort) ? this.allRows() : sort.apply(this.allRows())).filter(t => (filter.length === 0 || t.folder.toLowerCase().includes(filter)) && (Object.isNull(view) || t.views().has(view)));
  });
  protected readonly views: Signal<readonly GitWorkspaceViewCount[]> = computed(() =>
    Object.values(GitWorkspaceView).filter(view => view !== GitWorkspaceView.AgentsAtWork || GitAgents.all().length > 0)
      .map(view => new GitWorkspaceViewCount(view, this.allRows().filter(t => t.views().has(view)).length)));
  protected readonly hosts: Signal<readonly GitWorkspaceHost[]> = computed(() => GitWorkspaceHost.listOf(this.allRows(), t => GitPullRequests.of(t)));
  protected readonly side: Signal<GitWorkspaceSide> = computed(() => new GitWorkspaceSide(this.workspace()?.id ?? null, this.view, this.views, this.hosts,
    view => this.chooseView(view)));
  protected readonly runs: Signal<readonly GitWorkspaceRun[]> = computed(() => GitAgents.all().flatMap(provider => this.allRows().flatMap(row =>
    this.attempt(() => provider.listFor(row.folder)() ?? [], []).map(t => new GitWorkspaceRun(row.folder, row.name, provider, t)))));

  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly summaries: GitRepositorySummaries = new GitRepositorySummaries(this.context);
  private readonly pullRequests: GitWorkspacePullRequests = new GitWorkspacePullRequests(this.errors);
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly bulk: GitWorkspaceBulk = new GitWorkspaceBulk(this.client, this.errors);
  private readonly watched: Set<string> = new Set();
  private made: ReadonlyMap<string, GitWorkspaceRow> = new Map();
  private readonly focused: WritableSignal<number> = signal(0);
  private readonly page: IGitWorkspaceAcrossPage = {
    open: folder => this.open(folder),
    openPullRequest: (row, pullRequest) => this.openPullRequest(row, pullRequest),
    openReview: review => this.openReview(review),
    readWritten: folders => this.readWritten(folders)
  };
  protected readonly reviews: Signal<GitWorkspaceReviews> = this.pullRequests.reviewsOf(this.allRows);
  protected readonly across: Signal<GitWorkspaceAcross> = computed(() => new GitWorkspaceAcross(this.instance(), this.allRows(), this.runs(), this.reviews(), this.page));
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef<HTMLElement>);
  private rowFocus: HTMLElement | null = null;
  private rowFocusPlace: number = -1;
  private readonly nameField: Signal<ElementRef<HTMLInputElement> | undefined> = viewChild("nameField", { read: ElementRef<HTMLInputElement> });

  public constructor() {
    // A row that moves as the order changes keeps its focus, which the browser drops as the row's element moves: the
    // control focused in a row, and the row's place, are noted before the rows render, and after, the control is focused
    // again and, only when its row moved, scrolled into sight. A row the filter hides takes its focus with it.
    effect(() => {
      this.rows();
      const focused: Element | null = document.activeElement;
      this.rowFocus = focused instanceof HTMLElement && this.host.nativeElement.contains(focused) && !Object.isNull(focused.closest(Resources.workspaceRowSelector)) ? focused
        : null;
      this.rowFocusPlace = Object.isNull(this.rowFocus) ? -1 : this.placeOf(this.rowFocus);
    });
    afterRenderEffect(() => {
      this.rows();
      const kept: HTMLElement | null = this.rowFocus;
      if (Object.isNull(kept) || !kept.isConnected)
        return;
      kept.focus({ preventScroll: true });
      if (this.placeOf(kept) !== this.rowFocusPlace)
        kept.scrollIntoView({ block: "nearest" });
    });
    effect(() => {
      const kind: GitAddKind | null = GitAddRequests.asked();
      if (Object.isNull(kind) || this.instance() !== Resources.openRepositoriesInstance)
        return;
      untracked(() => {
        GitAddRequests.clear();
        this.add(kind);
      });
    });
    effect(() => {
      const field: HTMLInputElement | undefined = this.nameField()?.nativeElement;
      field?.focus();
      field?.select();
    });
    effect(() => {
      if (!Object.isNull(this.chosenView()) && Object.isNull(this.view()))
        untracked(() => this.chosenView.set(null));
    });
    effect(() => {
      const shown: ReadonlySet<string> = new Set(this.rows().map(t => t.folder));
      untracked(() => {
        for (const folder of [...this.watched].filter(t => !shown.has(t)))
          this.unwatch(folder);
      });
    });
    effect(() => {
      this.focused();
      for (const row of this.allRows()) {
        const summary: GitRepositorySummary | null = row.summary();
        this.pullRequests.changesOf(summary);
        untracked(() => this.pullRequests.refreshOnce(row.folder, summary));
      }
    });
    effect(() => {
      const folders: readonly string[] = this.folders();
      untracked(() => void this.summaries.readMissingAsync(folders));
    });
    effect(() => {
      this.focused();
      const summaries: readonly (GitRepositorySummary | null)[] = this.allRows().map(t => t.summary());
      for (const summary of summaries)
        this.pullRequests.changesOf(summary);
      untracked(() => this.pullRequests.refreshReviewsOnce(summaries));
    });
    const refresh = (): void => {
      void this.summaries.refreshAllAsync(this.folders());
      this.pullRequests.forget();
      this.focused.update(t => t + 1);
    };
    window.addEventListener("focus", refresh);
    SteadyRefresh.follow(inject(WindowPartTokens.shown), () => this.refreshPullRequests());
    const active: Signal<boolean> = inject(WindowPartTokens.activeDocument);
    const acrossViews: GitDetailView<GitWorkspaceAcross> = GitWorkspaceAcrossViews.of(this.context);
    acrossViews.follow(this.across, active, inject(Injector));
    GitWorkspaceSides.of(this.context).follow(this.side, active, inject(Injector));
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener("focus", refresh);
      this.summaries.dispose();
    });
  }

  protected async fetchAllAsync(): Promise<void> {
    this.isFetching.set(true);
    try {
      await this.summaries.fetchAllAsync(this.folders());
    }
    finally {
      this.isFetching.set(false);
    }
  }

  protected pullChosenAsync(): Promise<void> {
    const targets: readonly GitBulkTarget[] = GitWorkspaceOverview.targetsOf(this.chosenBehind());
    return this.writeAsync(Resources.pulledVerb, targets, () => this.bulk.pullAsync(targets));
  }

  protected newBranchInChosen(): void {
    const targets: readonly GitBulkTarget[] = GitWorkspaceOverview.targetsOf(this.chosenRows());
    const dialog = this.dialogs.open(GitBulkBranchDialogComponent, ".name");
    dialog.componentRef?.setInput("repositories", targets.map(t => t.repository));
    dialog.componentInstance?.answered.subscribe(name => {
      dialog.close();
      if (!Object.isNull(name))
        void this.writeAsync(Resources.formatBranchedVerb(name), targets, () => this.bulk.createBranchAsync(targets, name));
    });
  }

  protected add(kind: GitAddKind): void {
    if (kind === GitAddKind.Clone)
      this.clone();
    else if (kind === GitAddKind.Init)
      void this.initAsync();
    else
      void this.addRepositoryAsync();
  }

  private clone(): void {
    const dialog = this.dialogs.open(GitCloneDialogComponent, ".url");
    dialog.componentRef?.setInput("context", this.context);
    dialog.componentInstance?.answered.subscribe(folder => {
      dialog.close();
      if (!Object.isNull(folder))
        this.addAndOpen(folder);
    });
  }

  private async initAsync(): Promise<void> {
    const folder: string | null = await this.context.chooseFolderAsync();
    if (Object.isNull(folder))
      return;
    try {
      await this.client.initAsync(folder);
    }
    catch (error) {
      this.errors.handleError(error);
      return;
    }
    this.addAndOpen(folder);
  }

  private addAndOpen(folder: string): void {
    this.addFolders([folder]);
    GitWorkspacePages.openRepository(this.context, folder, this.errors);
  }

  private async addRepositoryAsync(): Promise<void> {
    const folder: string | null = await this.context.chooseFolderAsync();
    if (Object.isNull(folder))
      return;
    this.isScanning.set(true);
    this.result.set([new GitShownFailure(Resources.formatScanning(folder))]);
    let scan: GitRepositoryScan;
    try {
      scan = await this.client.scanRepositoriesAsync(folder);
    }
    catch (error) {
      this.result.set([]);
      this.errors.handleError(error);
      return;
    }
    finally {
      this.isScanning.set(false);
    }
    this.result.set(GitWorkspaceOverview.scanLinesOf(folder, scan).map(t => new GitShownFailure(t)));
    if (scan.end === ScanEnd.Repository)
      this.addFolders([folder]);
    else if (scan.repositories.length > 0)
      GitRepositoryScans.offer(this.dialogs, folder, scan, t => this.addFolders(t));
  }


  private addFolders(folders: readonly string[]): void {
    const workspace: GitWorkspace | null = this.workspace();
    for (const folder of folders)
      if (Object.isNull(workspace))
        GitRecentRepositories.remember(folder);
      else
        GitWorkspaces.addFolder(workspace.id, folder);
  }

  protected select(folder: string, isSelected: boolean): void {
    const selected: Set<string> = new Set(this.selected());
    if (isSelected)
      selected.add(folder);
    else
      selected.delete(folder);
    this.selected.set(selected);
  }

  protected removeChosen(): void {
    this.remove(this.chosen());
    this.selected.set(new Set());
  }

  protected remove(folders: ReadonlySet<string>): void {
    const workspace: GitWorkspace | null = this.workspace();
    if (Object.isNull(workspace))
      GitRecentRepositories.forget(folders);
    else
      GitWorkspaces.removeFolders(workspace.id, folders);
  }

  // The place among the rows of the row that holds an element.
  private placeOf(element: HTMLElement): number {
    return [...this.host.nativeElement.querySelectorAll(Resources.workspaceRowSelector)].findIndex(t => t.contains(element));
  }

  // A header's click sorts by its column, and a second one reverses it; on a workspace a third returns it to its own order.
  protected sortBy(column: GitWorkspaceColumn): void {
    const sort: GitWorkspaceSort | null = this.sort();
    if (!Object.isNull(this.workspace()) && sort?.column === column && sort.isDescending)
      GitWorkspaceSorts.clear(this.sortPage());
    else
      GitWorkspaceSorts.choose(this.sortPage(), Object.isNull(sort) ? new GitWorkspaceSort(column, false) : sort.next(column));
  }

  protected ariaSortOf(column: GitWorkspaceColumn): string | null {
    const sort: GitWorkspaceSort | null = this.sort();
    if (sort?.column !== column)
      return null;
    return sort.isDescending ? Resources.descendingSort : Resources.ascendingSort;
  }

  protected only(folder: string): ReadonlySet<string> {
    return new Set([folder]);
  }

  protected moveChosen(workspace: GitWorkspace, by: -1 | 1): void {
    GitWorkspaces.moveFolders(workspace.id, this.chosen(), by);
  }

  protected open(folder: string): void {
    GitWorkspacePages.openRepository(this.context, folder, this.errors);
  }

  protected fetchedOf(row: GitWorkspaceRow): string {
    return GitWorkspaceRow.fetchedOf(row.summary(), new Date(), this.dates);
  }

  protected openAcross(): void {
    GitWorkspaceAcrossViews.open(this.context);
  }

  protected openPullRequest(row: GitWorkspaceRow, pullRequest: GitPullRequestRow): void {
    if (this.pullRequests.open(row.folder, row.summary(), pullRequest))
      return;
    void this.context.openLinkAsync(pullRequest.url, { place: LinkPlace.System }).catch((error: unknown) => this.errors.handleError(error));
  }

  protected openReview(review: GitWorkspaceReview): void {
    if (this.pullRequests.openReview(review))
      return;
    void this.context.openLinkAsync(review.row.url, { place: LinkPlace.System }).catch((error: unknown) => this.errors.handleError(error));
  }

  protected chooseView(view: GitWorkspaceView | null): void {
    this.chosenView.set(view);
    if (!Object.isNull(view))
      void this.summaries.refreshAllAsync(this.folders());
  }

  protected rename(workspace: GitWorkspace): void {
    const name: string | null = this.renaming();
    if (Object.isNull(name))
      return;
    this.renaming.set(null);
    const trimmed: string = name.trim();
    if (trimmed.length === 0 || trimmed === workspace.name)
      return;
    GitWorkspaces.rename(workspace.id, trimmed);
    this.context.updateDocument(Resources.workspaceDocumentName, workspace.id, { title: trimmed });
  }

  protected removeWorkspace(workspace: GitWorkspace): void {
    GitWorkspaces.remove(workspace.id);
    GitWorkspacePages.open(this.context, null);
    this.context.closeDocument(Resources.workspaceDocumentName, workspace.id);
  }

  protected readWritten(folders: readonly string[]): void {
    void this.summaries.refreshAllAsync(folders);
  }

  private async writeAsync(verb: string, targets: readonly GitBulkTarget[], write: () => Promise<GitBulkResult>): Promise<void> {
    this.isWriting.set(true);
    this.result.set([]);
    const result: GitBulkResult = await write();
    this.result.set(GitWorkspaceOverview.resultLinesOf(verb, result));
    this.isWriting.set(false);
    void this.summaries.refreshAllAsync(targets.map(t => t.folder));
  }

  protected follow(folder: string, isVisible: boolean): void {
    if (!isVisible)
      this.unwatch(folder);
    else if (!this.watched.has(folder)) {
      this.watched.add(folder);
      this.summaries.watch(folder);
    }
  }

  private refreshPullRequests(): void {
    this.pullRequests.refreshAgain(this.allRows().filter(t => this.watched.has(t.folder)));
    this.pullRequests.refreshReviewsAgain(this.allRows().map(t => t.summary()));
  }

  private hasAgentsAtWork(folder: string): boolean {
    return GitAgents.all().some(provider => {
      let runs: readonly GitAgentRow[];
      try {
        runs = provider.listFor(folder)() ?? [];
      }
      catch (error) {
        this.errors.handleError(error);
        return false;
      }
      return runs.some(t => t.state === GitAgentState.Working || t.state === GitAgentState.WaitingForYou);
    });
  }

  private unwatch(folder: string): void {
    if (!this.watched.delete(folder))
      return;
    this.summaries.unwatch(folder);
  }

  private rowOf(folder: string): GitWorkspaceRow {
    const summary: Signal<GitRepositorySummary | null> = this.summaries.summaryOf(folder);
    const list: Signal<GitPullRequestList | null | undefined> = this.pullRequests.listOf(folder, summary);
    return new GitWorkspaceRow(folder, summary, this.pullRequests.branchOf(folder, summary, list), computed(() => this.hasAgentsAtWork(folder)),
      this.pullRequests.stackListOf(folder, summary, list), this.pullRequests.openListOf(folder, summary));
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
