/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ScrollingModule } from "@angular/cdk/scrolling";
import { NgTemplateOutlet } from "@angular/common";
import { Component, computed, DestroyRef, effect, ElementRef, ErrorHandler, inject, input, type InputSignal, linkedSignal,
  output, type OutputEmitterRef, type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { DiffFile, DiffHunk, GitDiff, LineCounts } from "@noldova/git.protocol";
import { ButtonComponent, ButtonVariant, DialogService, FileBadgeComponent, IconButtonComponent, SectionHeaderActionDirective, SectionHeaderCaretPosition, SectionHeaderComponent,
  SectionHeaderDetailDirective, TooltipDirective } from "@noldova/ui.components.angular";

import { GitDiffRowKind } from "../../enums/git-diff-row-kind.ts";
import { GitDiscardOutcome } from "../../enums/git-discard-outcome.ts";
import { GitFileGroupKind } from "../../enums/git-file-group-kind.ts";
import { GitFileTone } from "../../enums/git-file-tone.ts";
import { GitCodeSpan } from "../../models/git-code-span.ts";
import { GitDiffRow } from "../../models/git-diff-row.ts";
import type { GitFileItem } from "../../models/git-file-item.ts";
import { GitFileSegment } from "../../models/git-file-segment.ts";
import type { GitFileGroup } from "../../models/git-file-group.ts";
import type { GitFileRow } from "../../models/git-file-row.ts";
import type { GitMissingContent } from "../../models/git-missing-content.ts";
import { Resources } from "../../../resources.ts";
import { GitContentMissingComponent } from "../git-content-missing/git-content-missing.component.ts";
import { GitDiscardDialogComponent } from "../git-discard-dialog/git-discard-dialog.component.ts";
import { FocusKeeper } from "../../services/focus-keeper.ts";
import { GitCodeColors } from "../../services/git-code-colors.ts";
import { GitFileTree } from "../../services/git-file-tree.ts";
import { GitFileLayoutButtonComponent } from "../git-file-layout-button/git-file-layout-button.component.ts";
import { GitKeyboardRowDirective } from "./git-keyboard-row.directive.ts";
import { GitRowSize } from "../../services/git-row-size.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitViewOptions } from "../../services/git-view-options.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

// What the discard dialog names: the path, or every change with how many of its files are new.
interface IDiscardAsk {
  readonly path: string;
  readonly untracked: boolean;
  readonly files: number | null;
  readonly everything: boolean;
  readonly newFiles: number;
  readonly lineEnds: boolean;
}

@Component({
  selector: "nol-git-file-group",
  imports: [ButtonComponent, FileBadgeComponent, GitContentMissingComponent, GitFileLayoutButtonComponent, GitKeyboardRowDirective, IconButtonComponent, NgTemplateOutlet,
    ScrollingModule, SectionHeaderActionDirective, SectionHeaderComponent, SectionHeaderDetailDirective, TooltipDirective],
  templateUrl: "./git-file-group.component.html",
  styleUrl: "./git-file-group.component.css"
})
export class GitFileGroupComponent {
  private static readonly NONE: ReadonlySet<number> = new Set<number>();
  private static groupIds: number = 0;
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly requests: Map<string, number> = new Map();
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly colors: GitCodeColors = inject(GitCodeColors);

  protected readonly resources: typeof Resources = Resources;
  protected readonly kinds: typeof GitFileGroupKind = GitFileGroupKind;
  protected readonly lineKinds: typeof GitDiffRowKind = GitDiffRowKind;
  protected readonly tones: typeof GitFileTone = GitFileTone;
  protected readonly offersInlineDiff: boolean = GitViewOptions.offersInlineDiff;
  protected readonly state: GitViewStateService = inject(GitViewStateService);
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly caretStart: SectionHeaderCaretPosition = SectionHeaderCaretPosition.Start;
  // The id of the rows' element, which the header's fold button names as the region it controls.
  protected readonly rowsId: string = `nol-git-file-group-${++GitFileGroupComponent.groupIds}`;
  protected readonly isOpen: Signal<boolean> = computed(() => !this.state.foldedGroups().has(this.group().kind));
  protected readonly open: WritableSignal<ReadonlySet<string>> = signal(new Set<string>());
  protected readonly wrapped: WritableSignal<ReadonlySet<string>> = signal(new Set<string>());
  protected readonly diffs: WritableSignal<ReadonlyMap<string, readonly GitDiffRow[]>> = signal(new Map<string, readonly GitDiffRow[]>());
  protected readonly missing: WritableSignal<ReadonlyMap<string, GitMissingContent>> = signal<ReadonlyMap<string, GitMissingContent>>(new Map());
  protected readonly hunks: WritableSignal<ReadonlyMap<string, readonly DiffHunk[]>> = signal(new Map<string, readonly DiffHunk[]>());
  protected readonly chosen: WritableSignal<ReadonlyMap<string, ReadonlySet<number>>> = signal(new Map<string, ReadonlySet<number>>());
  protected readonly showsAll: WritableSignal<boolean> = signal(false);
  // The current row a long list would hide. It stays listed once another row is current, so the rows don't move under the pointer of a person who clicks one.
  private readonly keptRow: Signal<string | null> = linkedSignal<string | null, string | null>({
    source: () => this.group().rows.slice(Resources.shownFilesMaximum - 1).find(t => t.key === this.current())?.key ?? null,
    computation: (hidden, previous) => hidden ?? previous?.value ?? null
  });
  protected readonly shownRows: Signal<readonly GitFileRow[]> = computed(() => {
    const rows: readonly GitFileRow[] = this.group().rows;
    const kept: string | null = this.keptRow();

    return this.showsAll() || rows.length <= Resources.shownFilesMaximum ? rows
      : rows.filter((t, i) => i < Resources.shownFilesMaximum - 1 || t.key === kept);
  });
  protected readonly closed: WritableSignal<ReadonlySet<string>> = signal(new Set<string>());
  protected readonly items: Signal<readonly GitFileItem[]> = computed(() => GitFileTree.itemsOf(this.shownRows(), this.state.fileLayout(), this.closed()));
  protected readonly trackItem = (_index: number, item: GitFileItem): string => item.key;
  protected readonly segments: Signal<readonly GitFileSegment[]> = computed(() => GitFileSegment.of(this.items(), this.open(), Resources.fileRunDrawnMaximum));
  protected readonly rowPixels: Signal<number> = new GitRowSize(this.host, inject(DestroyRef)).pixels;
  protected readonly discardable: Signal<readonly GitFileRow[]> = computed(() => this.group().rows.filter(t => !t.isSubmodule));
  // The files of the Changes group whose only change is their line ends, also those a long list doesn't show.
  protected readonly lineEndRows: Signal<readonly GitFileRow[]> = computed(() => GitFileGroupComponent.lineEndRowsOf(this.group().rows));
  protected readonly hiddenCount: Signal<number> = computed(() => this.group().rows.length - this.shownRows().length);
  protected readonly codes: Signal<ReadonlyMap<string, readonly (readonly GitCodeSpan[])[]>> = computed(() => {
    const open: ReadonlySet<string> = this.open();
    const diffs: ReadonlyMap<string, readonly GitDiffRow[]> = this.diffs();
    const codes: Map<string, readonly (readonly GitCodeSpan[])[]> = new Map<string, readonly (readonly GitCodeSpan[])[]>();
    for (const item of this.items()) {
      const rows: readonly GitDiffRow[] | undefined = Object.isNull(item.row) ? undefined : diffs.get(item.row.key);
      if (!Object.isNull(item.row) && !Object.isUndefined(rows) && open.has(item.row.key))
        codes.set(item.row.key, GitCodeSpan.rowsOf(rows, this.colors.tokenizerOf(item.row.path), this.colors.tokenTypes));
    }

    return codes;
  });

  public readonly group: InputSignal<GitFileGroup> = input.required<GitFileGroup>();
  // The key of the row whose diff is in the active tab, in whichever group it is.
  public readonly current: InputSignal<string | null> = input<string | null>(null);
  public readonly openConflict: OutputEmitterRef<string> = output<string>();
  public readonly openDiff: OutputEmitterRef<GitFileRow> = output<GitFileRow>();

  public constructor() {
    inject(DestroyRef).onDestroy(FocusKeeper.keep(this.host));
    effect(() => {
      this.state.status();
      const rows: readonly GitFileRow[] = this.group().rows;
      untracked(() => {
        for (const row of rows)
          if (this.open().has(row.key))
            this.load(row);
      });
    });
  }

  // Scrolls the current row into view, as little as that takes. A row in a closed folder or a folded group stays hidden.
  public reveal(): void {
    const segments: readonly GitFileSegment[] = this.segments();
    const at: number = segments.findIndex(t => t.items.some(u => u.key === this.current()));
    const segment: GitFileSegment | undefined = segments[at];
    const drawn: Element | undefined = this.host.querySelectorAll(Resources.fileSegmentSelector)[at];
    if (Object.isUndefined(segment) || Object.isUndefined(drawn))
      return;
    const index: number = segment.items.findIndex(t => t.key === this.current());
    if (!segment.isVirtual) {
      [...drawn.children].slice(index, index + 1).forEach(t => t.scrollIntoView({ block: "nearest" }));
      return;
    }
    // A long run draws only the rows near the screen, so a probe stands where the row will be.
    const probe: HTMLElement = GitRowSize.probeAt(index * this.rowPixels());
    drawn.append(probe);
    probe.scrollIntoView({ block: "nearest" });
    probe.remove();
  }

  protected toggle(row: GitFileRow): void {
    this.open.update(t => GitFileGroupComponent.toggled(t, row.key));
    if (this.open().has(row.key))
      this.load(row);
  }

  protected openRowOf(item: GitFileItem): GitFileRow | null {
    return !Object.isNull(item.row) && this.open().has(item.row.key) ? item.row : null;
  }

  // How many characters a row shows between its name and its letter, without the counts' signs.
  protected detailCharactersOf(row: GitFileRow): number {
    if (!Object.isNull(row.format))
      return row.format.length;
    const counts: LineCounts | null = row.counts;
    return Object.isNull(counts) ? row.kind?.length ?? 0 : `${counts.added}${row.tone === GitFileTone.Untracked ? "" : counts.removed}`.length;
  }

  protected insetOf(depth: number): number | null {
    return depth === 0 ? null : Resources.filledRowStartRem + depth * Resources.groupFileStepRem;
  }

  protected toggleFolder(folder: string): void {
    this.closed.update(t => GitFileGroupComponent.toggled(t, folder));
  }

  protected toggleWrap(row: GitFileRow): void {
    this.wrapped.update(t => GitFileGroupComponent.toggled(t, row.key));
  }

  protected rowsOf(row: GitFileRow): readonly GitDiffRow[] {
    return this.diffs().get(row.key) ?? [new GitDiffRow(GitDiffRowKind.Meta, Resources.loadingDiff)];
  }

  protected codesOf(row: GitFileRow): readonly (readonly GitCodeSpan[])[] {
    return this.codes().get(row.key) ?? GitCodeSpan.rowsOf(this.rowsOf(row), null, this.colors.tokenTypes);
  }

  protected chosenOf(row: GitFileRow): ReadonlySet<number> {
    return this.chosen().get(row.key) ?? GitFileGroupComponent.NONE;
  }

  protected choose(row: GitFileRow, line: number): void {
    this.chosen.update(t => new Map([...t, [row.key, GitFileGroupComponent.toggled(this.chosenOf(row), line)]]));
  }

  protected linesOf(row: GitFileRow, hunk: GitDiffRow): readonly number[] {
    const chosen: ReadonlySet<number> = this.chosenOf(row);
    const lines: readonly number[] = hunk.hunk.filter(t => chosen.has(t));

    return lines.length === 0 ? hunk.hunk : lines;
  }

  protected hunkLabelOf(row: GitFileRow, hunk: GitDiffRow): string {
    const staged: boolean = row.group === GitFileGroupKind.Staged;
    const count: number = hunk.hunk.filter(t => this.chosenOf(row).has(t)).length;
    if (count === 0)
      return staged ? Resources.unstageHunkLabel : Resources.stageHunkLabel;

    return staged ? Resources.formatUnstageLines(count) : Resources.formatStageLines(count);
  }

  protected stageLines(row: GitFileRow, lines: readonly number[]): void {
    const hunks: readonly DiffHunk[] = [...this.hunks()].filter(([key]) => key === row.key).flatMap(([, shown]) => shown);
    void this.state.stageLinesAsync(row.path, lines, hunks, row.group === GitFileGroupKind.Staged);
  }

  protected setOpen(isOpen: boolean): void {
    this.state.setGroupOpen(this.group().kind, isOpen);
  }

  protected moveAll(): void {
    void (this.group().kind === GitFileGroupKind.Staged ? this.state.unstageAllAsync() : this.state.stageAllAsync());
  }

  // Asks before discarding every change, also those a long list doesn't show, naming how many files it changes and how many new ones it deletes.
  // Submodules are left out, as the runtime leaves them, and the discard is based on the status the dialog counted from, so one that moved is asked again.
  protected async discardAllAsync(): Promise<void> {
    const rows: readonly GitFileRow[] = this.currentRows().filter(t => !t.isSubmodule);
    const basedOn: string | null = this.state.shownFingerprint();
    await this.askAsync({ path: "", untracked: false, files: rows.length, everything: true, newFiles: rows.filter(t => t.tone === GitFileTone.Untracked).length,
      lineEnds: false },
      async () => {
        if (await this.state.discardAllAsync(basedOn) === GitDiscardOutcome.Moved && this.currentRows().some(t => !t.isSubmodule))
          await this.discardAllAsync();
      });
  }

  // Asks first, and is based on the status the dialog counted from, so one that moved is asked again.
  protected async restoreLineEndsAsync(): Promise<void> {
    const rows: readonly GitFileRow[] = GitFileGroupComponent.lineEndRowsOf(this.currentRows());
    const basedOn: string | null = this.state.shownFingerprint();
    await this.askAsync({ path: "", untracked: false, files: rows.length, everything: false, newFiles: 0, lineEnds: true }, async () => {
      if (await this.state.discardAsync(rows.map(t => t.path), basedOn) === GitDiscardOutcome.Moved && GitFileGroupComponent.lineEndRowsOf(this.currentRows()).length > 0)
        await this.restoreLineEndsAsync();
    });
  }

  protected stageLineEnds(): void {
    void this.state.stageAsync(this.lineEndRows().map(t => t.path));
  }

  protected move(row: GitFileRow): void {
    void (row.group === GitFileGroupKind.Staged ? this.state.unstageAsync([row.path]) : this.state.stageAsync([row.path]));
  }

  protected moveFolder(folder: string): void {
    const paths: readonly string[] = this.rowsUnder(folder).map(t => t.path);
    void (this.group().kind === GitFileGroupKind.Staged ? this.state.unstageAsync(paths) : this.state.stageAsync(paths));
  }

  protected async discardAsync(row: GitFileRow): Promise<void> {
    await this.askDiscardAsync(row.path, [row], null);
  }

  // A folder's discard counts and resolves like Discard all: without submodules, and based on the status the dialog counted from.
  protected async discardFolderAsync(folder: string): Promise<void> {
    const rows: readonly GitFileRow[] = this.discardableUnder(folder);
    const basedOn: string | null = this.state.shownFingerprint();
    await this.askDiscardAsync(folder, rows, rows.length, async () => {
      if (await this.state.discardAsync(rows.map(t => t.path), basedOn) === GitDiscardOutcome.Moved && this.discardableUnder(folder).length > 0)
        await this.discardFolderAsync(folder);
    });
  }

  private async askDiscardAsync(path: string, rows: readonly GitFileRow[], files: number | null,
    discard: () => Promise<unknown> = () => this.state.discardAsync(rows.map(t => t.path))): Promise<void> {
    await this.askAsync({ path, untracked: rows.every(t => t.tone === GitFileTone.Untracked), files, everything: false, newFiles: 0, lineEnds: false }, discard);
  }

  private async askAsync(ask: IDiscardAsk, discard: () => Promise<unknown>): Promise<void> {
    const undoable: boolean = await this.state.canUndoDiscardAsync();
    const dialog = this.dialogs.open(GitDiscardDialogComponent, ".cancel");
    dialog.componentRef?.setInput("path", ask.path);
    dialog.componentRef?.setInput("untracked", ask.untracked);
    dialog.componentRef?.setInput("undoable", undoable);
    dialog.componentRef?.setInput("files", ask.files);
    dialog.componentRef?.setInput("everything", ask.everything);
    dialog.componentRef?.setInput("newFiles", ask.newFiles);
    dialog.componentRef?.setInput("lineEnds", ask.lineEnds);
    dialog.componentInstance?.answered.subscribe(isDiscarded => {
      dialog.close();
      if (isDiscarded)
        void discard();
    });
  }

  // The group's rows as the status reads now: a dialog asks again right after a read, before the group's input catches up.
  private currentRows(): readonly GitFileRow[] {
    return this.state.groups().filter(t => t.kind === this.group().kind).flatMap(t => t.rows);
  }

  private discardableUnder(folder: string): readonly GitFileRow[] {
    const prefix: string = `${folder}${Resources.slash}`;

    return this.currentRows().filter(t => !t.isSubmodule && t.path.startsWith(prefix));
  }

  private rowsUnder(folder: string): readonly GitFileRow[] {
    const prefix: string = `${folder}${Resources.slash}`;

    return this.group().rows.filter(t => t.path.startsWith(prefix));
  }

  protected load(row: GitFileRow): void {
    this.loadAsync(row).catch((error: unknown) => this.errors.handleError(error));
  }

  private async loadAsync(row: GitFileRow): Promise<void> {
    const request: number = (this.requests.get(row.key) ?? 0) + 1;
    this.requests.set(row.key, request);
    let rows: readonly GitDiffRow[];
    let hunks: readonly DiffHunk[] = [];
    let missing: GitMissingContent | null = null;
    try {
      const diff: GitDiff = await this.state.diffAsync(row.scope, row.path);
      const file: DiffFile | undefined = diff.files.find(t => t.path === row.path);
      rows = GitDiffRow.rowsOf(file ?? null);
      hunks = file?.hunks ?? [];
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        throw error;
      missing = GitRuntimeClient.isContentMissing(error) ? this.state.missingContentOf(row.scope, row.path) : null;
      rows = [new GitDiffRow(GitDiffRowKind.Meta, GitViewStateService.messageOf(error))];
    }
    if (this.requests.get(row.key) !== request)
      return;
    this.diffs.update(t => new Map([...t, [row.key, rows]]));
    this.hunks.update(t => new Map([...t, [row.key, hunks]]));
    const left: ReadonlyMap<string, GitMissingContent> = new Map([...this.missing()].filter(([key]) => key !== row.key));
    this.missing.set(Object.isNull(missing) ? left : new Map([...left, [row.key, missing]]));
    this.chosen.update(t => new Map([...t].filter(([key]) => key !== row.key)));
  }

  private static lineEndRowsOf(rows: readonly GitFileRow[]): readonly GitFileRow[] {
    return rows.filter(t => t.group === GitFileGroupKind.Changes && t.isLineEndsOnly);
  }

  private static toggled<T>(current: ReadonlySet<T>, key: T): ReadonlySet<T> {
    const next: Set<T> = new Set(current);
    if (!next.delete(key))
      next.add(key);

    return next;
  }
}
