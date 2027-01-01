/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, DestroyRef, effect, type EffectRef, ElementRef, ErrorHandler, inject, InjectionToken, Injector, input, type InputSignal, linkedSignal, type Signal,
  signal, untracked, viewChild, type WritableSignal } from "@angular/core";
import { CoreConditions, type IBackgroundRunner, KeySequence, SlicedRunner, TextDocument, UndoHistory } from "@noldova/code.editor";
import { DiffSide, DocumentDiff } from "@noldova/code.editor.diff";
import { type DiffActionEvent, DiffEditorComponent, DiffLayout, type DiffPlace } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";
import { Confirmation, FileNotOpenedException, FileNotShownException, type IWindowPartContext, WindowPartTokens } from "@noldova/desktop.window";
import { DiffScope, DiffScopeKind, FailureCode, FileState, type GitFileTexts, GitShownFile, type GitStatus, type StatusEntry } from "@noldova/git.protocol";
import { AddressBarBorder, AddressBarComponent, AddressSegment, ButtonComponent, ButtonVariant, DialogService, IconButtonComponent, MenuComponent,
  MenuItemComponent, MenuTriggerDirective, TooltipDirective } from "@noldova/ui.components.angular";

import { GitViewPhase } from "../../enums/git-view-phase.ts";
import { GitChangeRevert } from "../../models/git-change-revert.ts";
import { GitDiffPicture } from "../../models/git-diff-picture.ts";
import { GitDiffTarget } from "../../models/git-diff-target.ts";
import { GitDiffTexts } from "../../models/git-diff-texts.ts";
import { GitDiffView } from "../../models/git-diff-view.ts";
import { GitFormatChange } from "../../models/git-format-change.ts";
import { GitMissingContent } from "../../models/git-missing-content.ts";
import { GitShownChange } from "../../models/git-shown-change.ts";
import { GitWriteTarget } from "../../models/git-write-target.ts";
import { Resources } from "../../../resources.ts";
import { GitContentMissingComponent } from "../git-content-missing/git-content-missing.component.ts";
import { GitCodeColors } from "../../services/git-code-colors.ts";
import { GitDiffPages } from "../../services/git-diff-pages.ts";
import { GitDiffPlaces } from "../../services/git-diff-places.ts";
import { GitDiffWhitespace } from "../../services/git-diff-whitespace.ts";
import { GitDiffWrap } from "../../services/git-diff-wrap.ts";
import { GitDiscards } from "../../services/git-discards.ts";
import { GitFolder } from "../../services/git-folder.ts";
import { GitLanguagesAhead } from "../../services/git-languages-ahead.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";
import { GitShowDetailsComponent } from "../git-show-details/git-show-details.component.ts";

@Component({
  selector: "nol-git-diff-document",
  imports: [AddressBarComponent, ButtonComponent, DiffEditorComponent, GitContentMissingComponent, GitShowDetailsComponent, IconButtonComponent, MenuComponent, MenuItemComponent,
    MenuTriggerDirective, TooltipDirective],
  providers: [GitViewStateService, { provide: GitViewStateService.countsLines, useValue: false }],
  templateUrl: "./git-diff-document.component.html",
  styleUrl: "./git-diff-document.component.css"
})
export class GitDiffDocumentComponent {
  private static readonly COMING: readonly GitViewPhase[] = [GitViewPhase.NoFolder, GitViewPhase.Loading];
  public static readonly diffRunner: InjectionToken<IBackgroundRunner> = new InjectionToken<IBackgroundRunner>("GitDiffDocumentComponent.diffRunner");
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly injector: Injector = inject(Injector);
  private readonly dialogs: DialogService = inject(DialogService);
  private readonly colors: GitCodeColors = inject(GitCodeColors);
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly runner: IBackgroundRunner = inject(GitDiffDocumentComponent.diffRunner, { optional: true }) ?? new SlicedRunner();
  private reads: number = 0;
  private readonly isSaving: WritableSignal<boolean> = signal(false);
  private isDirty: boolean = false;
  // Counts the drafts dropped unsaved, so a stage that waited for one ends with it.
  private drops: number = 0;
  private releaseText: (() => void) | null = null;
  private loaded: string = "";
  private saving: Promise<boolean> = Promise.resolve(true);
  private unlisten: (() => void) | null = null;
  private resume: ((elsewhere: GitStatus | null) => void) | null = null;
  private frame: number = 0;
  // An observer reports after a frame's callbacks, among which the editor can still hide its new lines until they are colored, and right before its paint.
  private readonly beforePaint: ResizeObserver = new ResizeObserver(() => this.releaseIfDrawn());
  private readonly places: GitDiffPlaces = inject(GitDiffPlaces);

  // From the click until the file's texts are compared.
  private readonly opening: Signal<boolean> = computed(() => !this.showsNote() && this.view()?.isCompared() !== true);

  protected readonly resources: typeof Resources = Resources;
  protected readonly previousTip: string = Resources.formatKeyTip(Resources.previousChangeLabel, GitDiffDocumentComponent.keysOf(Resources.previousChangeKey));
  protected readonly nextTip: string = Resources.formatKeyTip(Resources.nextChangeLabel, GitDiffDocumentComponent.keysOf(Resources.nextChangeKey));
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly state: GitViewStateService = inject(GitViewStateService);
  protected readonly whitespace: GitDiffWhitespace = inject(GitDiffWhitespace);
  protected readonly wrap: GitDiffWrap = inject(GitDiffWrap);
  protected readonly wrapLabel: Signal<string> = computed(() => this.wrap.isOn() ? Resources.unwrapLinesLabel : Resources.wrapLinesLabel);
  protected readonly target: Signal<GitDiffTarget> = computed(() => GitDiffTarget.fromInstance(this.instance()));
  // The repository the texts were first read in; every later read and write is refused in another, such as the one around it once the repository itself is gone.
  private readonly repository: WritableSignal<string | null> = linkedSignal<string, string | null>({ source: () => this.target().folder, computation: () => null });
  protected readonly view: WritableSignal<GitDiffView | null> = signal<GitDiffView | null>(null);
  protected readonly picture: WritableSignal<GitDiffPicture | null> = signal<GitDiffPicture | null>(null);
  protected readonly binary: WritableSignal<boolean> = signal(false);
  protected readonly missing: WritableSignal<boolean> = signal(false);
  protected readonly readFailure: WritableSignal<GitShownFailure | null> = signal<GitShownFailure | null>(null);
  protected readonly missingContent: WritableSignal<GitMissingContent | null> = signal<GitMissingContent | null>(null);
  private readonly texts: WritableSignal<GitFileTexts | null> = signal<GitFileTexts | null>(null);
  protected readonly saveFailure: WritableSignal<GitShownFailure | null> = signal<GitShownFailure | null>(null);
  protected readonly changedOnDisk: WritableSignal<boolean> = signal(false);
  protected readonly canStage: Signal<boolean> = computed(() => this.target().staged || !this.changedOnDisk());
  protected readonly language: Signal<string | null> = computed(() => this.colors.languageOf(this.target().path));
  private readonly status: Signal<GitStatus | null> = computed(() => this.state.folder() === this.target().folder ? this.state.status() : null);
  // The view's folder status is still coming, so whether an empty side is missing isn't known yet.
  private readonly statusComing: Signal<boolean> = computed(() => this.state.folder() === this.target().folder
    && GitDiffDocumentComponent.COMING.includes(this.state.phase()));
  private readonly removedWhole: Signal<boolean> = computed(() => this.missing() || this.entryIs(this.target().staged ? t => t.index === FileState.Deleted
    : t => t.worktree === FileState.Deleted));
  private readonly addedWhole: Signal<boolean> = computed(() => this.entryIs(this.target().staged ? t => t.index === FileState.Added
    : t => t.worktree === FileState.Untracked || t.index === FileState.Untracked));
  // What changed that the two sides don't show, as the file was last read.
  protected readonly formatNote: Signal<string | null> = computed(() => {
    const texts: GitFileTexts | null = this.texts();
    if (Object.isNull(texts) || !Object.isNull(this.readFailure()))
      return null;
    const entry: StatusEntry | undefined = this.entry();
    const executable: boolean | null = (this.target().staged ? entry?.indexExecutable : entry?.worktreeExecutable) ?? null;

    return new GitFormatChange(texts.lineEnds, texts.byteOrderMark, executable)
      .noteOf(!texts.binary && GitDiffTexts.lines(texts.original) === GitDiffTexts.lines(texts.modified));
  });
  protected readonly sideBySide: DiffLayout = DiffLayout.SideBySide;
  private readonly missingSide: Signal<DiffSide | null> = computed(() => this.removedWhole() ? DiffSide.Modified : this.addedWhole() ? DiffSide.Original : null);
  protected readonly originalLabel: Signal<string> = computed(() => this.target().staged ? Resources.headLabel : Resources.stagedSideLabel);
  protected readonly modifiedLabel: Signal<string> = computed(() => this.target().staged ? Resources.stagedSideLabel : Resources.workingTreeSideLabel);
  protected readonly borderless: AddressBarBorder = AddressBarBorder.None;
  protected readonly filePath: Signal<string> = computed(() => `${this.target().folder}${Resources.slash}${this.target().path}`);
  // A segment per folder from the repository's top, then the file, each with its full path.
  protected readonly segments: Signal<readonly AddressSegment[]> = computed(() => {
    const target: GitDiffTarget = this.target();
    const names: readonly string[] = target.path.split(Resources.slash);

    return names.map((t, i) => new AddressSegment(t, `${target.folder}${Resources.slash}${names.slice(0, i + 1).join(Resources.slash)}`,
      i < names.length - 1 ? Resources.folderIcon : null));
  });
  // A folder's chevron lists the folders and files under it that the status holds, as the window can't list a folder on disk: folders first.
  // A list opened while the status is still coming waits for it, or it would hold the open file alone; any other is there by the next frame.
  protected readonly childrenOf = async (path: string): Promise<readonly AddressSegment[]> => {
    if (this.statusComing())
      await this.statusCameAsync();
    return this.changedIn(path);
  };
  protected readonly stageFileLabel: Signal<string> = computed(() => this.target().staged ? Resources.unstageFileLabel : Resources.stageFileLabel);
  private readonly editor: Signal<DiffEditorComponent | undefined> = viewChild(DiffEditorComponent);
  private readonly editorElement: Signal<ElementRef<HTMLElement> | undefined> = viewChild(DiffEditorComponent, { read: ElementRef });
  private readonly pictureElement: Signal<ElementRef<HTMLElement> | undefined> = viewChild<ElementRef<HTMLElement>>("pictureHost");
  private readonly barPictureElement: Signal<ElementRef<HTMLElement> | undefined> = viewChild<ElementRef<HTMLElement>>("barPictureHost");
  private readonly headElement: Signal<ElementRef<HTMLElement>> = viewChild.required<ElementRef<HTMLElement>>("head");
  private readonly countElement: Signal<ElementRef<HTMLElement> | undefined> = viewChild<ElementRef<HTMLElement>>("count");
  protected readonly changeNote: Signal<string | null> = computed(() => {
    const editor: DiffEditorComponent | undefined = this.editor();
    if (Object.isUndefined(editor) || this.view()?.isCompared() !== true)
      return null;
    const current: number | null = editor.currentIndex();

    return Object.isNull(current) ? Resources.formatChangeCount(editor.changeCount()) : Resources.formatChangeNote(current + 1, editor.changeCount());
  });

  public readonly instance: InputSignal<string> = input.required<string>();

  public constructor() {
    effect(() => {
      const target: GitDiffTarget = this.target();
      this.status();
      this.statusComing();
      untracked(() => {
        this.resumeSave();
        void this.readAsync(target);
      });
    });
    effect(() => {
      const view: GitDiffView | null = this.view();
      if (!Object.isNull(view) && !this.isHeld() && view.diff.missingSide !== this.sideMissingIn(view.diff.original.text(), view.diff.modified.text()))
        untracked(() => this.build(this.target(), view.diff.original.text(), view.diff.modified.text(), this.missing()));
    });
    inject(GitLanguagesAhead).holdWhile(this.opening);
    effect(() => {
      const instance: string = this.instance();
      untracked(() => this.keepLast(GitDiffPages.takeLeft(instance)));
    });
    effect(() => {
      const host: ElementRef<HTMLElement> | undefined = this.pictureElement();
      const bar: ElementRef<HTMLElement> | undefined = this.barPictureElement();
      if (!Object.isUndefined(host) && !Object.isUndefined(bar))
        this.picture()?.showIn(host.nativeElement, bar.nativeElement);
    });
    const folder: Signal<string> = computed(() => this.target().folder);
    const destroy: DestroyRef = inject(DestroyRef);
    const active: Signal<boolean> = inject(WindowPartTokens.activeDocument);
    destroy.onDestroy(GitFolder.follow(folder, active));
    destroy.onDestroy(GitDiffPages.follow(this.target, active, () => this.pictureOf(), () => this.canCloseAsync()));
    destroy.onDestroy(() => this.keepPlace());
    destroy.onDestroy(() => this.releaseDraft());
    destroy.onDestroy(() => this.drop());
    destroy.onDestroy(() => this.endWatch());
  }

  protected previous(): void {
    this.editor()?.previousChange();
  }

  protected next(): void {
    this.editor()?.nextChange();
  }

  protected stageFile(): void {
    void this.stageFileAsync(this.target());
  }

  protected openFile(): void {
    void this.openFileAsync(this.target());
  }

  protected discardFile(): void {
    void this.discardFileAsync(this.target());
  }

  protected act(view: GitDiffView, event: DiffActionEvent): void {
    if (!view.canAct(event.change))
      return;
    if (event.action.id !== Resources.revertChangeAction) {
      void this.stageAsync(this.target(), GitShownChange.of(view.diff, event.change));
      return;
    }
    view.history.seal();
    view.history.apply(GitChangeRevert.of(view.diff, event.change, Date.now()));
    view.history.seal();
  }

  protected reload(): void {
    void this.readAsync(this.target(), true);
  }

  protected retry(): void {
    const view = this.view();
    if (!Object.isNull(view) && !this.isSaving() && Object.isNull(this.resume))
      this.saving = this.saveAsync(this.target(), view.diff);
  }

  protected showsNote(): boolean {
    return this.binary() || !Object.isNull(this.readFailure());
  }

  private pictureOf(): GitDiffPicture | null {
    if (this.showsNote())
      return null;
    const editor: ElementRef<HTMLElement> | undefined = this.editorElement();
    const picture: GitDiffPicture | null = this.picture();
    if (!Object.isNull(picture))
      return picture.renewed();

    return Object.isUndefined(editor) ? null : GitDiffPicture.of(editor.nativeElement, this.headElement().nativeElement);
  }

  private keepPlace(): void {
    const view: GitDiffView | null = this.view();
    const editor: DiffEditorComponent | undefined = this.editor();
    if (!Object.isNull(view) && !Object.isUndefined(editor))
      this.places.keep(this.target(), view.texts(), editor.place());
  }

  private keepLast(picture: GitDiffPicture | null): void {
    if (Object.isNull(picture))
      return;
    this.picture.set(picture);
    this.frame = requestAnimationFrame(() => this.releaseOnceDrawn(picture));
  }

  private releaseOnceDrawn(picture: GitDiffPicture): void {
    this.endWatch();
    const editor: ElementRef<HTMLElement> | undefined = this.editorElement();
    // The editor can hide the lines it has until they are colored, for a time of its own, and the document would be empty meanwhile.
    const hasLines: boolean = !Object.isUndefined(editor) && GitDiffPicture.hasLines(editor.nativeElement);
    if (this.showsNote() || (picture.isOver && !hasLines)) {
      this.picture.set(null);
      return;
    }
    this.frame = requestAnimationFrame(() => this.releaseOnceDrawn(picture));
    if (!Object.isUndefined(editor))
      this.beforePaint.observe(editor.nativeElement);
  }

  private releaseIfDrawn(): void {
    const editor: ElementRef<HTMLElement> | undefined = this.editorElement();
    const picture: GitDiffPicture | null = this.picture();
    if (Object.isUndefined(editor) || Object.isNull(picture) || !GitDiffPicture.isDrawn(editor.nativeElement))
      return;
    // The bar has its count once the texts are compared, so both change with the diff in one frame, unless that takes too long.
    if (Object.isUndefined(this.countElement()) && !picture.isOver)
      return;
    this.endWatch();
    picture.remove();
    this.picture.set(null);
  }

  private endWatch(): void {
    cancelAnimationFrame(this.frame);
    this.beforePaint.disconnect();
  }

  private entry(): StatusEntry | undefined {
    return this.status()?.entries.find(t => t.path === this.target().path);
  }

  // Whether the document's path names one file: a path that isn't UTF-8 only reads like its file's name, which another file can really have.
  private isExact(): boolean {
    return this.status()?.entries.some(t => t.path === this.target().path && !Object.isUndefined(t.pathBytes)) !== true;
  }

  private entryIs(test: (entry: StatusEntry) => boolean): boolean {
    const entry: StatusEntry | undefined = this.entry();

    return !Object.isUndefined(entry) && test(entry);
  }

  private async readAsync(target: GitDiffTarget, isReload: boolean = false): Promise<void> {
    if (!isReload && this.isHeld())
      return;
    const read: number = ++this.reads;
    const originalPath: string | null = target.staged ? GitViewStateService.originalPathOf(this.status(), target.path) : null;
    try {
      const texts: GitFileTexts = await this.client.fileTextsAsync(target.folder, target.path, target.staged, originalPath, this.repository());
      if (read !== this.reads || (!isReload && this.isHeld()) || this.waitsForSide(texts))
        return;
      this.repository.set(texts.repository);
      if (isReload) {
        this.changedOnDisk.set(false);
        this.releaseDraft();
        this.saving = Promise.resolve(true);
        this.loaded = texts.modified;
      }
      this.readFailure.set(null);
      this.missingContent.set(null);
      this.binary.set(texts.binary);
      this.texts.set(texts);
      const wasMissing: boolean = this.missing();
      this.missing.set(texts.missing);
      const view: GitDiffView | null = this.view();
      if (Object.isNull(view) || wasMissing !== texts.missing || !view.shows(texts.original, texts.modified))
        this.show(target, texts);
    } catch (error) {
      if (read !== this.reads)
        return;
      if (this.isHeld()) {
        this.errors.handleError(error);
        return;
      }
      this.missingContent.set(GitRuntimeClient.isContentMissing(error)
        ? new GitMissingContent(target.folder, new DiffScope(target.staged ? DiffScopeKind.Staged : DiffScopeKind.Worktree), target.path, originalPath) : null);
      this.readFailure.set(GitShownFailure.of(error, target.folder));
    }
  }

  // A first view drawn with both sides before the status says one is missing would flash two panes, so it waits for the status, which reads the texts again.
  private waitsForSide(texts: GitFileTexts): boolean {
    return Object.isNull(this.view()) && this.statusComing() && !texts.missing && (texts.original.length === 0 || texts.modified.length === 0);
  }

  private show(target: GitDiffTarget, texts: GitFileTexts): void {
    this.loaded = texts.modified;
    this.build(target, texts.original, texts.modified, texts.missing);
  }

  private build(target: GitDiffTarget, original: string, modified: string, missing: boolean): void {
    const startPlace: DiffPlace | null = Object.isNull(this.view()) ? this.places.placeOf(target, GitDiffTexts.of(original, modified)) : null;
    this.drop();
    this.saving = Promise.resolve(true);
    const diff: DocumentDiff = new DocumentDiff(TextDocument.fromText(original), TextDocument.fromText(modified), undefined, this.runner,
      this.sideMissingIn(original, modified));
    this.unlisten = target.staged || missing ? null : diff.modified.onChange(() => this.save(target, diff));
    const isCompared: WritableSignal<boolean> = signal(false);
    this.view.set(new GitDiffView(diff, new UndoHistory(diff.modified), target.staged, this.canStage, !missing, isCompared, startPlace));
    void diff.settledAsync().then(() => isCompared.set(true));
  }

  private sideMissingIn(original: string, modified: string): DiffSide | null {
    const missing: DiffSide | null = this.missingSide();

    return Object.isNull(missing) || (missing === DiffSide.Original ? original : modified).length === 0 ? missing : null;
  }

  private drop(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.view()?.diff[Symbol.dispose]();
  }

  private isHeld(): boolean {
    return this.isSaving() || this.isDirty || this.changedOnDisk();
  }

  private resumeSave(elsewhere: GitStatus | null = null): void {
    const resume: ((elsewhere: GitStatus | null) => void) | null = this.resume;
    this.resume = null;
    resume?.(elsewhere);
  }

  private async canCloseAsync(): Promise<boolean> {
    await this.saving;
    return !this.isHeld() || await this.context.confirmAsync(new Confirmation(Resources.dropEditsTitle,
      Resources.formatDropEdits(this.target().path), Resources.dropEditsLabel, true));
  }

  private releaseDraft(): void {
    this.saveFailure.set(null);
    if (this.isDirty)
      this.drops++;
    this.isDirty = false;
    this.releaseText?.();
    this.releaseText = null;
  }

  private save(target: GitDiffTarget, diff: DocumentDiff): void {
    this.reads++;
    if (Object.isNull(this.releaseText)) {
      this.context.keepDocument(Resources.diffDocumentName, this.instance());
      this.releaseText = this.context.registerUnsavedText();
    }
    if (this.changedOnDisk())
      return;
    this.isDirty = true;
    if (!this.isSaving())
      this.saving = this.saveAsync(target, diff);
  }

  // A refused change is one the file no longer holds as shown, so the document shows the file as it is now.
  private async stageAsync(target: GitDiffTarget, change: GitShownChange): Promise<void> {
    const at: GitWriteTarget | null = await this.saveFirstAsync(target, target.staged ? Resources.unstageChangeLabel : Resources.stageChangeLabel);
    if (!Object.isNull(at) && !await this.state.stageChangeAsync(target.path, change, target.staged, this.repository(), at))
      await this.readAsync(this.target());
  }

  private async stageFileAsync(target: GitDiffTarget): Promise<void> {
    let shown: GitShownFile = this.shownFile();
    const at: GitWriteTarget | null = target.staged
      ? await this.state.targetInAsync(target.folder, Resources.unstageLabel)
      : await this.saveFirstAsync(target, Resources.stageLabel, () => {
        shown = this.shownFile();
      });
    if (!Object.isNull(at) && !await this.state.moveFileAsync(target.path, target.staged, shown, this.repository(), at))
      await this.readAsync(this.target());
  }

  // The file as the document last showed or saved it.
  private shownFile(): GitShownFile {
    const texts: GitFileTexts | null = this.texts();
    return new GitShownFile(texts?.binary === true ? null : this.loaded, this.missing() || texts?.stagedMissing === true);
  }

  protected showInFolder(path: string): void {
    void this.showInFolderAsync(path);
  }

  // A deleted file or folder can't be shown, so its nearest folder the system shows takes its place, up to the repository's.
  private async showInFolderAsync(path: string): Promise<void> {
    const folder: string = this.target().folder;
    for (let shown: string = path; ; shown = shown.slice(0, shown.lastIndexOf(Resources.slash)))
      try {
        await this.context.showInFolderAsync(shown);
        return;
      } catch (error) {
        if (!(error instanceof FileNotShownException) || shown.length <= folder.length) {
          this.errors.handleError(error);
          return;
        }
      }
  }

  private statusCameAsync(): Promise<void> {
    return new Promise<void>(resolve => {
      const wait: EffectRef = effect(() => {
        if (this.statusComing())
          return;
        wait.destroy();
        resolve();
      }, { injector: this.injector });
    });
  }

  private changedIn(path: string): readonly AddressSegment[] {
    const target: GitDiffTarget = this.target();
    const prefix: string = `${path.slice(target.folder.length + Resources.slash.length)}${Resources.slash}`;
    const children: Map<string, boolean> = new Map<string, boolean>();
    for (const changed of [target.path, ...(this.status()?.entries ?? []).map(t => t.path)]) {
      if (!changed.startsWith(prefix) || changed.length === prefix.length)
        continue;
      const rest: string = changed.slice(prefix.length);
      const cut: number = rest.indexOf(Resources.slash);
      const name: string = cut < 0 ? rest : rest.slice(0, cut);
      children.set(name, children.get(name) === true || cut >= 0);
    }

    return [...children].sort(([a, isFolder], [b, otherIsFolder]) => Number(otherIsFolder) - Number(isFolder) || a.localeCompare(b))
      .map(([name, isFolder]) => new AddressSegment(name, `${path}${Resources.slash}${name}`, isFolder ? Resources.folderIcon : null));
  }

  private async openFileAsync(target: GitDiffTarget): Promise<void> {
    const path: string = `${target.folder}${Resources.slash}${target.path}`;
    try {
      await this.context.openFileAsync(path);
    } catch (error) {
      if (!(error instanceof FileNotOpenedException)) {
        this.errors.handleError(error);
        return;
      }
      await this.context.showInFolderAsync(path).catch((shown: unknown) => this.errors.handleError(shown));
    }
  }

  private async discardFileAsync(target: GitDiffTarget): Promise<void> {
    await GitDiscards.askAsync(this.state, this.dialogs, () => this.entryIs(() => true)
      ? { paths: [target.path], path: target.path, inexact: this.isExact() ? null : target.path, untracked: this.entryIs(t => t.worktree === FileState.Untracked), files: null, newFiles: 0, formats: [] } : null, target.folder);
  }

  // What the write is based on once the edits are saved, in the document's own repository, also when the view shows another one by then. Null when they can't
  // be saved, which a notice says while the view shows another repository, since the document that says it isn't shown then, or were dropped meanwhile, which
  // drops what waited for them too. Once they are saved, saved runs, before the status is read, since that read can bring a newer text.
  private async saveFirstAsync(target: GitDiffTarget, action: string, saved: () => void = () => undefined): Promise<GitWriteTarget | null> {
    const drops: number = this.drops;
    if (!Object.isNull(this.saveFailure()))
      this.retry();
    let isSaved: boolean = await this.saving;
    if (!Object.isNull(this.resume)) {
      const at: GitWriteTarget | null = await this.newestAsync(target, action);
      if (Object.isNull(at) || drops !== this.drops)
        return null;
      this.resumeSave(at.status);
      isSaved = await this.saving;
    }
    if (drops !== this.drops)
      return null;
    if (isSaved) {
      saved();
      return await this.newestAsync(target, action);
    }
    await this.state.failElsewhereAsync(target.folder, action, this.saveFailure() ?? new GitShownFailure(Resources.fileChangedElsewhereNote));

    return null;
  }

  private async newestAsync(target: GitDiffTarget, action: string): Promise<GitWriteTarget | null> {
    if (this.state.folder() === target.folder)
      await this.state.refreshAsync();
    return await this.state.targetInAsync(target.folder, action);
  }

  private async saveAsync(target: GitDiffTarget, diff: DocumentDiff, elsewhere: GitStatus | null = null): Promise<boolean> {
    this.isSaving.set(true);
    try {
      while (this.isDirty) {
        const status: GitStatus | null = this.status() ?? elsewhere;
        if (Object.isNull(status)) {
          this.resume = at => {
            this.saving = this.saveAsync(target, diff, at);
          };
          return false;
        }
        this.isDirty = false;
        const text: string = diff.modified.text();
        await this.client.saveFileAsync(target.folder, target.path, text, this.loaded, status.fingerprint, this.repository());
        this.loaded = text;
      }

      this.releaseDraft();
      return true;
    } catch (error) {
      this.isDirty = true;
      if (GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale) {
        this.saveFailure.set(null);
        this.changedOnDisk.set(true);
      } else {
        this.saveFailure.set(GitShownFailure.of(error, target.folder, Resources.formatSaveFailure(GitViewStateService.messageOf(error))));
        this.errors.handleError(error);
      }

      return false;
    } finally {
      this.isSaving.set(false);
    }
  }

  private static keysOf(key: string): string {
    return KeySequence.parse(key, Resources.primaryModifier).label(CoreConditions.platform.defaultValue);
  }
}
