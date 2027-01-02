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
import { GitFileGroupKind } from "../../enums/git-file-group-kind.ts";
import { GitFileTone } from "../../enums/git-file-tone.ts";
import type { GitFormatKind } from "../../enums/git-format-kind.ts";
import type { IGitDiscardAsk } from "../../interfaces/i-git-discard-ask.ts";
import { GitCodeSpan } from "../../models/git-code-span.ts";
import { GitDiffRow } from "../../models/git-diff-row.ts";
import type { GitFileItem } from "../../models/git-file-item.ts";
import { GitFileSegment } from "../../models/git-file-segment.ts";
import type { GitFileGroup } from "../../models/git-file-group.ts";
import { GitFileRow } from "../../models/git-file-row.ts";
import { GitFormatChange } from "../../models/git-format-change.ts";
import type { GitMissingContent } from "../../models/git-missing-content.ts";
import { Resources } from "../../../resources.ts";
import { GitContentMissingComponent } from "../git-content-missing/git-content-missing.component.ts";
import { FocusKeeper } from "../../services/focus-keeper.ts";
import { GitCodeColors } from "../../services/git-code-colors.ts";
import { GitDiscards } from "../../services/git-discards.ts";
import { GitFileTree } from "../../services/git-file-tree.ts";
import { GitFileLayoutButtonComponent } from "../git-file-layout-button/git-file-layout-button.component.ts";
import { GitKeyboardRowDirective } from "./git-keyboard-row.directive.ts";
import { GitRowSize } from "../../services/git-row-size.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitViewOptions } from "../../services/git-view-options.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

@Component({
  selector: "nol-git-file-group",
  imports: [ButtonComponent, FileBadgeComponent, GitContentMissingComponent, GitFileLayoutButtonComponent, GitKeyboardRowDirective, GitShowDetailsComponent, IconButtonComponent, NgTemplateOutlet,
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
  // The files of the Changes group whose lines all read the same, also those a long list doesn't show.
  protected readonly formatRows: Signal<readonly GitFileRow[]> = computed(() => GitFileGroupComponent.formatRowsOf(this.group().rows));
  protected readonly formatNote: Signal<string> = computed(() =>
    Resources.formatOnlyKinds(this.formatRows().length, GitFileGroupComponent.formatsOf(this.formatRows())));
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
  protected discardAllAsync(): Promise<void> {
    return this.askDiscardAsync(() => this.currentRows().filter(t => !t.isSubmodule),
      rows => ({ paths: null, path: "", inexact: GitFileGroupComponent.inexactOf(rows), untracked: false, files: rows.length, newFiles: rows.filter(t => t.tone === GitFileTone.Untracked).length, formats: [] }));
  }

  protected restoreFormatsAsync(): Promise<void> {
    return this.askDiscardAsync(() => this.countedFormatRows(),
      rows => ({ ...GitFileGroupComponent.askOf("", rows, rows.length), formats: GitFileGroupComponent.formatsOf(rows) }));
  }

  protected stageFormats(): void {
    const rows: readonly GitFileRow[] = this.countedFormatRows();
    if (rows.length > 0)
      void this.state.stageAsync(rows.map(t => t.path));
  }

  protected move(row: GitFileRow): void {
    this.moveRows([row]);
  }

  protected moveFolder(folder: string): void {
    this.moveRows(this.rowsUnder(folder));
  }

  private moveRows(rows: readonly GitFileRow[]): void {
    const paths: readonly string[] = rows.map(t => t.path);
    const bytes: readonly string[] | null = GitFileRow.bytesOf(rows);
    void (this.group().kind === GitFileGroupKind.Staged ? this.state.unstageAsync(paths, bytes) : this.state.stageAsync(paths, bytes));
  }

  protected discardAsync(row: GitFileRow): Promise<void> {
    return this.askDiscardAsync(() => this.currentRows().filter(t => t.path === row.path && t.pathBytes === row.pathBytes), rows => GitFileGroupComponent.askOf(row.path, rows, null));
  }

  // A folder's discard counts and resolves like Discard all: without submodules, and based on the status the dialog counted from.
  protected discardFolderAsync(folder: string): Promise<void> {
    return this.askDiscardAsync(() => this.discardableUnder(folder), rows => GitFileGroupComponent.askOf(folder, rows, rows.length));
  }

  private askDiscardAsync(find: () => readonly GitFileRow[], ask: (rows: readonly GitFileRow[]) => IGitDiscardAsk): Promise<void> {
    return GitDiscards.askAsync(this.state, this.dialogs, () => {
      const rows: readonly GitFileRow[] = find();
      return rows.length === 0 ? null : ask(rows);
    });
  }

  private static askOf(path: string, rows: readonly GitFileRow[], files: number | null): IGitDiscardAsk {
    return { paths: rows.map(t => t.path), path, inexact: GitFileGroupComponent.inexactOf(rows), untracked: rows.every(t => t.tone === GitFileTone.Untracked), files, newFiles: 0, formats: [] };
  }

  private static inexactOf(rows: readonly GitFileRow[]): string | null {
    return rows.find(t => !t.isExact)?.path ?? null;
  }

  // The group's rows as the status reads now: a dialog asks again right after a read, before the group's input catches up.
  private currentRows(): readonly GitFileRow[] {
    return this.state.groups().filter(t => t.kind === this.group().kind).flatMap(t => t.rows);
  }

  // Those files by the counts of the very status a write would rest on. Counts from a status before it may miss a line edited since.
  private countedFormatRows(): readonly GitFileRow[] {
    return this.state.isCounted() ? GitFileGroupComponent.formatRowsOf(this.currentRows()) : [];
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
      rows = [GitDiffRow.failed(GitShownFailure.of(error, this.state.folder()))];
    }
    if (this.requests.get(row.key) !== request)
      return;
    this.diffs.update(t => new Map([...t, [row.key, rows]]));
    this.hunks.update(t => new Map([...t, [row.key, hunks]]));
    const left: ReadonlyMap<string, GitMissingContent> = new Map([...this.missing()].filter(([key]) => key !== row.key));
    this.missing.set(Object.isNull(missing) ? left : new Map([...left, [row.key, missing]]));
    this.chosen.update(t => new Map([...t].filter(([key]) => key !== row.key)));
  }

  // The rows of files whose lines all read the same, each of which names what else changed. A write goes by path, so a path that may be another file's too is left out.
  private static formatRowsOf(rows: readonly GitFileRow[]): readonly GitFileRow[] {
    return rows.filter(t => t.group === GitFileGroupKind.Changes && t.isExact && t.formats.length > 0);
  }

  private static formatsOf(rows: readonly GitFileRow[]): readonly GitFormatKind[] {
    return GitFormatChange.allOf(rows.map(t => t.formats));
  }

  private static toggled<T>(current: ReadonlySet<T>, key: T): ReadonlySet<T> {
    const next: Set<T> = new Set(current);
    if (!next.delete(key))
      next.add(key);

    return next;
  }
}
