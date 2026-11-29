/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, inject, linkedSignal, output, type OutputEmitterRef, signal, type Signal, type WritableSignal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import "@noldova/context.core";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { type IWindowPartContext, RuntimeRequestException, TimeFormatService, WindowPartTokens } from "@noldova/desktop.window";
import { type HostRepository, HostRepositoryList } from "@noldova/git.hosting.protocol";
import type { GitCloneProgress } from "@noldova/git.protocol";
import { ButtonComponent, ButtonVariant, ChoicePillsComponent, DialogComponent, DialogSize, ProgressComponent, SelectOption,
  TextFieldComponent } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import { GitHostFailure } from "../../models/git-host-failure.ts";
import type { GitCloneSource } from "../../models/git-clone-source.ts";
import { GitCloneFolders } from "../../services/git-clone-folders.ts";
import { GitCloneSources } from "../../services/git-clone-sources.ts";
import { GitHostAccounts } from "../../services/git-host-accounts.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

@Component({
  selector: "nol-git-clone-dialog",
  imports: [ButtonComponent, ChoicePillsComponent, DialogComponent, FormsModule, ProgressComponent, TextFieldComponent],
  templateUrl: "./git-clone-dialog.component.html",
  styleUrl: "./git-clone-dialog.component.css"
})
export class GitCloneDialogComponent {
  public readonly answered: OutputEmitterRef<string | null> = output<string | null>();

  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly dates: TimeFormatService = inject(TimeFormatService);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly lists: WritableSignal<ReadonlyMap<string, HostRepositoryList | string>> = signal<ReadonlyMap<string, HostRepositoryList | string>>(new Map());
  private isClosed: boolean = false;

  protected readonly resources: typeof Resources = Resources;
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
  protected readonly rows: Signal<readonly HostRepository[]> = computed(() => {
    const list: HostRepositoryList | string | null = this.listOf(this.source());
    const text: string = this.filter().trim().toLowerCase();
    return list instanceof HostRepositoryList ? list.rows.filter(t => t.name.toLowerCase().includes(text)) : [];
  });
  protected readonly status: Signal<string | null> = computed(() => {
    const list: HostRepositoryList | string | null = this.listOf(this.source());
    if (Object.isNull(list))
      return Resources.cloneListReading;
    if (Object.isString(list))
      return list;
    if (!list.isSignedIn)
      return Resources.cloneListSignedOut;
    if (list.rows.length === 0)
      return Resources.cloneListEmpty;
    if (this.rows().length === 0)
      return Resources.cloneListNoMatches;
    return list.hasMore ? Resources.formatCloneListMore(list.rows.length) : null;
  });
  protected readonly url: Signal<string> = computed(() => Object.isNull(this.source()) ? this.typed().trim() : this.picked()?.url ?? "");
  protected readonly name: WritableSignal<string> = linkedSignal(() => GitCloneFolders.nameOf(this.url()));
  protected readonly parent: Signal<string | null> = GitCloneFolders.parent;
  protected readonly isName: Signal<boolean> = computed(() => GitCloneFolders.isName(this.name()));
  protected readonly folder: Signal<string | null> = computed(() => {
    const parent: string | null = this.parent();
    return Object.isNull(parent) || this.name().length === 0 || !this.isName() ? null : GitCloneFolders.join(parent, this.name());
  });
  protected readonly progress: WritableSignal<GitCloneProgress | null> = signal<GitCloneProgress | null>(null);
  protected readonly progressText: Signal<string> = computed(() => {
    const progress: GitCloneProgress | null = this.progress();
    return Object.isNull(progress) ? Resources.cloneStarting : Resources.formatClonePhase(progress.phase, progress.percent);
  });
  protected readonly failure: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly canClone: Signal<boolean> = computed(() => this.url().length > 0 && !Object.isNull(this.folder()) && Object.isNull(this.cloning()));

  protected choose(key: string): void {
    this.chosen.set(key);
    this.picked.set(null);
    this.failure.set(null);
    const source: GitCloneSource | null = this.source();
    if (!Object.isNull(source) && !this.lists().has(source.key))
      void this.readAsync(source);
  }

  protected pick(repository: HostRepository): void {
    this.picked.set(repository);
    this.failure.set(null);
  }

  protected async chooseParentAsync(): Promise<void> {
    const parent: string | null = await this.context.chooseFolderAsync();
    if (!Object.isNull(parent))
      GitCloneFolders.remember(parent);
  }

  protected async cloneAsync(): Promise<void> {
    const folder: string | null = this.folder();
    if (!this.canClone() || Object.isNull(folder))
      return;
    const id: string = crypto.randomUUID();
    this.cloning.set(id);
    this.progress.set(null);
    this.failure.set(null);
    const stop: () => void = this.client.onCloneProgress(t => {
      if (t.progress === id)
        this.progress.set(t);
    });
    try {
      await this.client.cloneAsync(this.url(), folder, id);
      if (!this.isClosed)
        this.answered.emit(folder);
    }
    catch (error) {
      if (!GitCloneDialogComponent.isCancelled(error))
        this.failure.set(GitViewStateService.messageOf(error));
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
    this.client.cancelCloneAsync(id).catch((error: unknown) => this.context.log(Resources.formatCloneCancelFailed(GitViewStateService.messageOf(error))));
  }

  protected dismiss(): void {
    const id: string | null = this.cloning();
    if (!Object.isNull(id))
      this.client.cancelCloneAsync(id).catch((error: unknown) => this.context.log(Resources.formatCloneCancelFailed(GitViewStateService.messageOf(error))));
    this.close();
  }

  private close(): void {
    this.isClosed = true;
    this.answered.emit(null);
  }

  private listOf(source: GitCloneSource | null): HostRepositoryList | string | null {
    return Object.isNull(source) ? null : this.lists().get(source.key) ?? null;
  }

  private async readAsync(source: GitCloneSource): Promise<void> {
    let answer: HostRepositoryList | string;
    try {
      answer = await source.readAsync();
    }
    catch (error) {
      answer = GitHostFailure.of(error, Resources.cloneListFailed).textOf(source.host, this.dates);
    }
    this.lists.update(t => new Map([...t, [source.key, answer]]));
  }

  private static isCancelled(error: unknown): boolean {
    return error instanceof RuntimeRequestException && error.code === DesktopCode.Cancelled;
  }
}
