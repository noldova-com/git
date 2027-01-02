/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CdkVirtualScrollableElement } from "@angular/cdk/scrolling";
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, ErrorHandler, inject, Injector, type Signal, signal, untracked, viewChildren,
  type WritableSignal } from "@angular/core";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitFailure, type GitOperation, type GitRepositoryScan } from "@noldova/git.protocol";
import { ButtonComponent, ButtonSize, ButtonVariant, DialogService, SpinnerComponent } from "@noldova/ui.components.angular";

import { GitFileGroupKind } from "../../enums/git-file-group-kind.ts";
import { GitPart } from "../../enums/git-part.ts";
import { GitViewPhase } from "../../enums/git-view-phase.ts";
import { GitDiffTarget } from "../../models/git-diff-target.ts";
import { GitEmptyState } from "../../models/git-empty-state.ts";
import type { GitFileRow } from "../../models/git-file-row.ts";
import type { GitFolderLook } from "../../models/git-folder-look.ts";
import { GitOperationName } from "../../models/git-operation-name.ts";
import { Resources } from "../../../resources.ts";
import { FocusKeeper } from "../../services/focus-keeper.ts";
import { GitDiffDocuments } from "../../services/git-diff-documents.ts";
import { GitDiffPages } from "../../services/git-diff-pages.ts";
import { GitFolderKeys } from "../../services/git-folder-keys.ts";
import { GitFolderLooks } from "../../services/git-folder-looks.ts";
import { GitLanguagesAhead } from "../../services/git-languages-ahead.ts";
import { GitPendingSwitch } from "../../services/git-pending-switch.ts";
import { GitRepositoryScans } from "../../services/git-repository-scans.ts";
import { GitResolving } from "../../services/git-resolving.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import type { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitViewCommands } from "../../services/git-view-commands.ts";
import { GitViewOptions } from "../../services/git-view-options.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";
import { GitBranchCardComponent } from "../git-branch-card/git-branch-card.component.ts";
import { GitCommitCardComponent } from "../git-commit-card/git-commit-card.component.ts";
import { GitFileGroupComponent } from "../git-file-group/git-file-group.component.ts";
import { GitHostRowComponent } from "../git-host-row/git-host-row.component.ts";
import { GitRepositoryPickerComponent } from "../git-repository-picker/git-repository-picker.component.ts";
import { GitUndoMenuComponent } from "../git-undo-menu/git-undo-menu.component.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

@Component({
  selector: "nol-git-view",
  imports: [ButtonComponent, GitBranchCardComponent, GitCommitCardComponent, GitFileGroupComponent, GitHostRowComponent, GitRepositoryPickerComponent,
    GitShowDetailsComponent, GitUndoMenuComponent, SpinnerComponent],
  hostDirectives: [CdkVirtualScrollableElement],
  providers: [GitViewStateService],
  templateUrl: "./git-view.component.html",
  styleUrl: "./git-view.component.css"
})
export class GitViewComponent {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly dialogs: DialogService = inject(DialogService);

  protected readonly resources: typeof Resources = Resources;
  protected readonly phases: typeof GitViewPhase = GitViewPhase;
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly normal: ButtonSize = ButtonSize.Normal;
  protected readonly primary: ButtonVariant = ButtonVariant.Primary;
  protected readonly state: GitViewStateService = inject(GitViewStateService);
  protected readonly showsBranch: Signal<boolean> = GitViewOptions.showsBranch;
  protected readonly switching: Signal<string | null> = computed(() => GitPendingSwitch.branchOf(this.state.folder()));
  protected readonly empty: Signal<GitEmptyState | null> = computed(() => this.emptyOf(this.state.phase(), this.look()?.text() ?? ""));
  protected readonly linkFailed: WritableSignal<boolean> = signal(false);
  protected readonly firstConflict: Signal<string | null> = computed(() =>
    this.state.groups().filter(t => t.kind === GitFileGroupKind.Conflicts).flatMap(t => t.rows)[0]?.path ?? null);
  protected readonly foundIn = (look: GitFolderLook): GitRepositoryScan | null => GitRepositoryScans.foundIn(look);
  protected readonly offersGit: Signal<boolean> = computed(() => this.state.phase() === GitViewPhase.GitMissing || this.state.phase() === GitViewPhase.GitTooOld);
  protected readonly look: WritableSignal<GitFolderLook | null> = signal<GitFolderLook | null>(null);

  private readonly lookFolder: Signal<string | null> = computed(() => this.state.phase() === GitViewPhase.NotRepository ? this.state.readFolder() : null);
  private readonly offer = (folder: string, scan: GitRepositoryScan): void => GitRepositoryScans.offerAsTabs(this.dialogs, this.context, this.errors, folder, scan);

  // The key of the row whose diff is in the active tab: of the two a file can have, the one the diff shows, or the one that is left once the file moved.
  protected readonly current: Signal<string | null> = computed(() => {
    const target: GitDiffTarget | null = GitDiffPages.current();
    if (Object.isNull(target) || !GitFolderKeys.ofWindow.isSame(target.folder, this.state.readFolder()))
      return null;
    const rows: readonly GitFileRow[] = this.state.groups().flatMap(t => t.rows).filter(t => t.path === target.path);

    return (rows.find(t => (t.group === GitFileGroupKind.Staged) === target.staged) ?? rows[0])?.key ?? null;
  });

  private readonly lists: Signal<readonly GitFileGroupComponent[]> = viewChildren(GitFileGroupComponent);
  private readonly injector: Injector = inject(Injector);
  private readonly languages: GitLanguagesAhead = inject(GitLanguagesAhead);
  private followed: string | null = GitDiffPages.current()?.toInstance() ?? null;
  private chosen: string | null = null;
  private isRevealing: boolean = false;

  public constructor() {
    const destroyed: DestroyRef = inject(DestroyRef);
    destroyed.onDestroy(FocusKeeper.keep(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement));
    destroyed.onDestroy(GitViewCommands.attach(this.state));
    effect(() => {
      const folder: string | null = this.lookFolder();
      untracked(() => this.lookUnder(folder));
    });
    destroyed.onDestroy(() => this.lookUnder(null));
    effect(() => this.languages.prepare(this.state.groups().flatMap(t => t.rows).map(t => t.path)));
    effect(() => {
      const target: GitDiffTarget | null = GitDiffPages.current();
      const isListed: boolean = !Object.isNull(target) && !Object.isNull(this.state.status())
        && GitFolderKeys.ofWindow.isSame(target.folder, this.state.readFolder());
      untracked(() => this.follow(target?.toInstance() ?? null, isListed));
    });
  }

  protected async getGitAsync(): Promise<void> {
    this.linkFailed.set(false);
    try {
      await this.context.openLinkAsync(Resources.getGitAddress);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatLinkFailed(Resources.getGitAddress, String(error)));
      this.linkFailed.set(true);
    }
  }

  protected checkAgain(): void {
    void this.state.refreshAsync();
  }

  protected followAgain(): void {
    void this.state.followAgainAsync();
  }

  protected openConflict(folder: string, path: string): void {
    GitResolving.open(folder, path);
    this.context.openDocument(Resources.conflictsDocumentName, folder, Resources.formatConflictsTitle(folder));
  }

  protected openDiff(folder: string, row: GitFileRow): void {
    const target: GitDiffTarget = new GitDiffTarget(folder, row.path, row.group === GitFileGroupKind.Staged);
    const instance: string = target.toInstance();
    // A click on the row of the diff that is already in front opens nothing, so it's no reason to leave a later switch to its tab unfollowed.
    this.chosen = GitDiffPages.current()?.toInstance() === instance ? null : instance;
    GitDiffDocuments.open(this.context, target);
  }

  protected undoDiscard(): void {
    void this.state.undoDiscardAsync().catch((error: unknown) => this.errors.handleError(error));
  }

  protected dismissFailure(): void {
    this.state.failure.set(null);
  }

  protected operationOf(operation: GitOperation, branch: string | null): string {
    return Resources.formatOperation(Resources.operations[operation.kind], GitOperationName.of(operation), branch);
  }

  protected abortOperation(): void {
    void this.state.abortOperationAsync().catch((error: unknown) => this.errors.handleError(error));
  }

  protected continueOperation(): void {
    void this.state.continueOperationAsync().catch((error: unknown) => this.errors.handleError(error));
  }

  protected openFound(look: GitFolderLook, scan: GitRepositoryScan): void {
    void GitFolderLooks.offerKeptAsync(look, scan, new GitRuntimeClient(this.context), this.offer);
  }

  protected async initAsync(look: GitFolderLook): Promise<void> {
    try {
      if (await GitFolderLooks.initAsync(look, new GitRuntimeClient(this.context)))
        await this.state.followAgainAsync();
    }
    catch (error) {
      this.errors.handleError(error);
    }
  }

  protected skipOperation(): void {
    void this.state.skipOperationAsync().catch((error: unknown) => this.errors.handleError(error));
  }

  // Scrolls to the row of a diff that came to the front another way than by a click in the lists, once its repository's files are listed.
  private follow(instance: string | null, isListed: boolean): void {
    if (instance !== this.followed) {
      this.followed = instance;
      this.isRevealing = !Object.isNull(instance) && instance !== this.chosen;
      if (!Object.isNull(instance))
        this.chosen = null;
    }
    if (!this.isRevealing || !isListed)
      return;
    this.isRevealing = false;
    afterNextRender(() => this.lists().forEach(t => t.reveal()), { injector: this.injector });
  }

  private lookUnder(folder: string | null): void {
    const look: GitFolderLook | null = this.look();
    if (!Object.isNull(look))
      GitFolderLooks.leave(look, this.offer);
    this.look.set(Object.isNull(folder) ? null : GitFolderLooks.join(folder, new GitRuntimeClient(this.context), this.offer, error => {
      if (!GitRuntimeClient.isFailure(error))
        this.errors.handleError(error);
    }, GitViewOptions.takes(GitPart.History)));
  }

  // The heading already says that git couldn't read the folder, so a failure that says no more leaves only its button.
  private static failedOf(heading: string, failure: GitShownFailure): GitEmptyState {
    return new GitEmptyState(Resources.failureIcon, heading, failure.message === GitFailure.readFailedMessage ? "" : failure.message, failure);
  }

  private emptyOf(phase: GitViewPhase, lookText: string): GitEmptyState | null {
    // Both phases come with the failure they show.
    const failure: GitShownFailure | null = this.state.readFailure();
    if (!Object.isNull(failure) && (phase === GitViewPhase.Failed || phase === GitViewPhase.FolderFailed))
      return GitViewComponent.failedOf(phase === GitViewPhase.Failed ? Resources.failedHeading : Resources.folderFailedHeading, failure);
    switch (phase) {
      case GitViewPhase.NoFolder:
        return new GitEmptyState(Resources.noFolderIcon, Resources.noFolderHeading, Resources.noFolderText);
      case GitViewPhase.NotRepository:
        return new GitEmptyState(Resources.noFolderIcon, Resources.notRepositoryHeading, lookText);
      case GitViewPhase.FolderUnreadable:
        return new GitEmptyState(Resources.folderUnreadableIcon, Resources.folderUnreadableHeading, Resources.formatFolderUnreadableText(this.state.readFolder()));
      case GitViewPhase.GitMissing:
        return new GitEmptyState(Resources.gitMissingIcon, Resources.gitMissingHeading, Resources.gitMissingText);
      case GitViewPhase.GitTooOld:
        return new GitEmptyState(Resources.gitTooOldIcon, Resources.formatGitTooOldHeading(this.state.gitVersion()), Resources.gitTooOldText);
      default:
        return null;
    }
  }
}
