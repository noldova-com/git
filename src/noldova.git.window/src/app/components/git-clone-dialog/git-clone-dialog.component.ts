/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, type InputSignal, linkedSignal, output, type OutputEmitterRef, signal, type Signal,
  type WritableSignal
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import "@noldova/context.core";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { type IWindowPartContext, RuntimeRequestException, TimeFormatService } from "@noldova/desktop.window";
import { type HostRepository, HostRepositoryList } from "@noldova/git.hosting.protocol";
import type { GitCloneProgress } from "@noldova/git.protocol";
import { ButtonComponent, ButtonVariant, ChoicePillsComponent, DialogComponent, DialogSize, IconButtonComponent, ProgressComponent, SelectOption,
  TextFieldComponent, TooltipDirective } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitHostFailure } from "../../models/git-host-failure.ts";
import { GitCloneGroup } from "../../models/git-clone-group.ts";
import { GitCloneSearch } from "../../models/git-clone-search.ts";
import type { GitCloneSource } from "../../models/git-clone-source.ts";
import { GitActionNotices } from "../../services/git-action-notices.ts";
import { GitCloneFolders } from "../../services/git-clone-folders.ts";
import { GitCloneSources } from "../../services/git-clone-sources.ts";
import { GitHostAccounts } from "../../services/git-host-accounts.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitShownFailure } from "../../services/git-shown-failure.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

@Component({
  selector: "nol-git-clone-dialog",
  imports: [ButtonComponent, ChoicePillsComponent, DialogComponent, FormsModule, IconButtonComponent, ProgressComponent, TextFieldComponent, TooltipDirective],
  templateUrl: "./git-clone-dialog.component.html",
  styleUrl: "./git-clone-dialog.component.css"
})
export class GitCloneDialogComponent {
  private static lists: number = 0;

  public readonly context: InputSignal<IWindowPartContext> = input.required<IWindowPartContext>();
  public readonly answered: OutputEmitterRef<string | null> = output<string | null>();

  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector: Injector = inject(Injector);
  private readonly client: Signal<GitRuntimeClient> = computed(() => new GitRuntimeClient(this.context()));
  private readonly lists: WritableSignal<ReadonlyMap<string, HostRepositoryList | string>> = signal<ReadonlyMap<string, HostRepositoryList | string>>(new Map());
  private readonly list: Signal<HostRepositoryList | string | null> = computed(() => this.lists().get(this.chosen()) ?? null);
  private readonly found: WritableSignal<GitCloneSearch | null> = signal<GitCloneSearch | null>(null);
  private readonly search: Signal<GitCloneSearch | null> = computed(() => {
    const list: HostRepositoryList | string | null = this.list();
    const text: string = this.filter().trim();
    if (!(list instanceof HostRepositoryList) || !list.hasMore || text.length === 0)
      return null;
    const found: GitCloneSearch | null = this.found();
    return found?.key === this.chosen() && found.text === text ? found : new GitCloneSearch(this.chosen(), text, null);
  });
  private isClosed: boolean = false;

  protected readonly resources: typeof Resources = Resources;
  protected readonly listId: string = Resources.formatCloneListId(++GitCloneDialogComponent.lists);
  protected readonly pathId: string = Resources.formatClonePathId(this.listId);
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly size: DialogSize = DialogSize.Medium;
  protected readonly cloning: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly sources: Signal<readonly GitCloneSource[]> = computed(() => GitCloneSources.of(GitHostAccounts.accounts()));
  protected readonly options: Signal<readonly SelectOption[]> = computed(() => {
    const isCloning: boolean = !Object.isNull(this.cloning());
    return [new SelectOption(Resources.cloneUrlSource, Resources.cloneUrlTitle, null, isCloning), ...this.sources().map(t => new SelectOption(t.key, t.label, null, isCloning))];
  });
  protected readonly chosen: WritableSignal<string> = signal(Resources.cloneUrlSource);
  protected readonly source: Signal<GitCloneSource | null> = computed(() => this.sources().find(t => t.key === this.chosen()) ?? null);
  protected readonly typed: WritableSignal<string> = signal("");
  protected readonly filter: WritableSignal<string> = signal("");
  protected readonly picked: WritableSignal<HostRepository | null> = signal<HostRepository | null>(null);
  protected readonly groups: Signal<readonly GitCloneGroup[]> = computed(() => {
    const list: HostRepositoryList | string | null = this.list();
    const source: GitCloneSource | null = this.source();
    if (!(list instanceof HostRepositoryList) || Object.isNull(source))
      return [];
    const found: HostRepositoryList | string | null = this.search()?.answer ?? null;
    const text: string = this.filter().trim().toLowerCase();
    const rows: readonly HostRepository[] = found instanceof HostRepositoryList ? found.rows : list.rows.filter(t => t.name.toLowerCase().includes(text));
    const login: string = source.login;
    const owners: readonly string[] = [...new Set(rows.map(t => t.owner))]
      .sort((a, b) => Number(b === login) - Number(a === login) || a.localeCompare(b, undefined, { sensitivity: "base" }));
    let first: number = 0;
    return owners.map((owner, index) => {
      const group: GitCloneGroup = new GitCloneGroup(owner, Resources.formatCloneGroupId(this.listId, index), rows.filter(t => t.owner === owner), first);
      first += group.rows.length;
      return group;
    });
  });
  protected readonly rows: Signal<readonly HostRepository[]> = computed(() => this.groups().flatMap(t => t.rows));
  protected readonly activeId: Signal<string | null> = computed(() => {
    const index: number = this.rows().findIndex(t => t.url === this.picked()?.url);
    return index < 0 ? null : Resources.formatCloneOptionId(this.listId, index);
  });
  protected readonly isReading: Signal<boolean> = computed(() => Object.isNull(this.list()));
  protected readonly status: Signal<string | null> = computed(() => {
    const list: HostRepositoryList | string | null = this.list();
    if (Object.isNull(list))
      return Resources.cloneListReading;
    if (Object.isString(list))
      return list;
    if (!list.isSignedIn)
      return Resources.cloneListSignedOut;
    if (list.rows.length === 0)
      return Resources.cloneListEmpty;
    const search: GitCloneSearch | null = this.search();
    if (Object.isNull(search))
      return this.rows().length === 0 ? Resources.cloneListNoMatches : list.hasMore ? Resources.formatCloneListMore(list.rows.length) : null;
    if (Object.isNull(search.answer))
      return Resources.cloneListSearching;
    if (Object.isString(search.answer))
      return search.answer;
    if (this.rows().length === 0)
      return search.answer.hasMore ? Resources.cloneSearchNoMatchesMore : Resources.cloneListNoMatches;
    return search.answer.hasMore ? Resources.formatCloneListMore(this.rows().length) : null;
  });
  protected readonly url: Signal<string> = computed(() => Object.isNull(this.source()) ? this.typed().trim() : this.picked()?.url ?? "");
  protected readonly path: WritableSignal<string> = linkedSignal(() => {
    const parent: string | null = GitCloneFolders.parent();
    const name: string = GitCloneFolders.nameOf(this.url());
    return Object.isNull(parent) || name.length === 0 ? "" : GitCloneFolders.join(parent, name);
  });
  protected readonly pathProblem: Signal<string | null> = computed(() => {
    const path: string = this.path();
    const leaf: string = GitCloneFolders.leafOf(path);
    if (path.length === 0)
      return null;
    if (!GitCloneFolders.isFull(path))
      return Resources.clonePathNotFull;
    return leaf.length > 0 && GitCloneFolders.isName(leaf) ? null : Resources.cloneNameRefused;
  });
  protected readonly folder: Signal<string | null> = computed(() => this.path().length === 0 || !Object.isNull(this.pathProblem()) ? null : this.path());
  protected readonly progress: WritableSignal<GitCloneProgress | null> = signal<GitCloneProgress | null>(null);
  protected readonly progressText: Signal<string> = computed(() => {
    const progress: GitCloneProgress | null = this.progress();
    return Object.isNull(progress) ? Resources.cloneStarting : Resources.formatClonePhase(progress.phase, progress.percent);
  });
  protected readonly canClone: Signal<boolean> = computed(() => this.url().length > 0 && !Object.isNull(this.folder()) && Object.isNull(this.cloning()));

  public constructor() {
    effect(onCleanup => {
      const source: GitCloneSource | null = this.source();
      const search: GitCloneSearch | null = this.search();
      if (Object.isNull(source) || Object.isNull(search) || !Object.isNull(search.answer))
        return;
      const timer: ReturnType<typeof setTimeout> = setTimeout(() => void this.searchAsync(source, search.text), Resources.cloneSearchDelayMilliseconds);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected choose(key: string): void {
    this.chosen.set(key);
    this.picked.set(null);
    const source: GitCloneSource | null = this.source();
    if (!Object.isNull(source) && !this.lists().has(source.key))
      void this.readAsync(source, false);
  }

  protected refresh(source: GitCloneSource): void {
    this.lists.update(t => new Map([...t].filter(([key]) => key !== source.key)));
    this.found.set(null);
    this.picked.set(null);
    void this.readAsync(source, true);
  }

  protected pick(repository: HostRepository): void {
    if (!Object.isNull(this.cloning()))
      return;
    this.picked.set(repository);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      void this.cloneAsync();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
      return;
    event.preventDefault();
    const rows: readonly HostRepository[] = this.rows();
    const index: number = rows.findIndex(t => t.url === this.picked()?.url);
    const next: HostRepository | undefined = event.key === "ArrowUp" && index < 0 ? rows.at(-1) : rows[(index + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length];
    if (Object.isUndefined(next))
      return;
    this.pick(next);
    const id: string = Resources.formatCloneOptionId(this.listId, rows.indexOf(next));
    afterNextRender(() => this.host.querySelector(`#${id}`)?.scrollIntoView({ block: "nearest" }), { injector: this.injector });
  }

  protected async chooseParentAsync(): Promise<void> {
    const parent: string | null = await this.context().chooseFolderAsync();
    if (Object.isNull(parent))
      return;
    const leaf: string = GitCloneFolders.leafOf(this.path());
    const name: string = leaf.length > 0 ? leaf : GitCloneFolders.nameOf(this.url());
    GitCloneFolders.remember(parent);
    this.path.set(name.length === 0 ? "" : GitCloneFolders.join(parent, name));
  }

  protected async cloneAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (!this.canClone() || Object.isNull(folder))
      return;
    const id: string = crypto.randomUUID();
    this.cloning.set(id);
    this.progress.set(null);
    const stop: () => void = this.client().onCloneProgress(t => {
      if (t.progress === id)
        this.progress.set(t);
    });
    try {
      await this.client().cloneAsync(this.url(), folder, id);
      if (!this.isClosed)
        this.answered.emit(folder);
    }
    catch (error) {
      if (!GitCloneDialogComponent.isCancelled(error)) {
        const failed: GitShownFailure = GitShownFailure.of(error, folder);
        await new GitActionNotices(this.context(), Resources.gitModule).failAsync(Resources.cloneLabel, failed.message, failed.actions);
      }
    }
    finally {
      stop();
      this.cloning.set(null);
    }
  }

  protected cancel(): void {
    const id: string | null = this.cloning();
    if (Object.isNull(id)) {
      this.close();
      return;
    }
    this.client().cancelCloneAsync(id).catch((error: unknown) => this.context().log(Resources.formatCloneCancelFailed(GitViewStateService.messageOf(error))));
  }

  protected dismiss(): void {
    const id: string | null = this.cloning();
    if (!Object.isNull(id))
      this.client().cancelCloneAsync(id).catch((error: unknown) => this.context().log(Resources.formatCloneCancelFailed(GitViewStateService.messageOf(error))));
    this.close();
  }

  private close(): void {
    this.isClosed = true;
    this.answered.emit(null);
  }

  private async readAsync(source: GitCloneSource, isFresh: boolean): Promise<void> {
    let answer: HostRepositoryList | string;
    try {
      answer = await source.readAsync(isFresh);
    }
    catch (error) {
      answer = GitHostFailure.of(error, Resources.cloneListFailed).textOf(source.host, this.dates);
    }
    this.lists.update(t => new Map([...t, [source.key, answer]]));
  }

  private async searchAsync(source: GitCloneSource, text: string): Promise<void> {
    let answer: HostRepositoryList | string;
    try {
      answer = await source.searchAsync(text);
    }
    catch (error) {
      answer = GitHostFailure.of(error, Resources.cloneListFailed).textOf(source.host, this.dates);
    }
    if (this.search()?.key === source.key && this.filter().trim() === text)
      this.found.set(new GitCloneSearch(source.key, text, answer));
  }

  private static isCancelled(error: unknown): boolean {
    return error instanceof RuntimeRequestException && error.code === DesktopCode.Cancelled;
  }
}
