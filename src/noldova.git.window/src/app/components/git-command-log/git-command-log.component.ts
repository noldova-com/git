/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, ErrorHandler, inject, Injector, input, type InputSignal, type Signal, signal, untracked, viewChild,
  viewChildren, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, TimeFormatService, WindowPartTokens } from "@noldova/desktop.window";
import type { GitCommand, GitCommandLog, GitCommandOutput } from "@noldova/git.protocol";
import { IconButtonComponent, TooltipDirective } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import type { GitCommandAsk } from "../../models/git-command-ask.ts";
import { GitCommandLogs } from "../../services/git-command-logs.ts";
import { GitRuntimeClient } from "../../services/git-runtime-client.ts";
import { GitViewStateService } from "../../services/git-view-state.service.ts";

@Component({
  selector: "nol-git-command-log",
  imports: [IconButtonComponent, TooltipDirective],
  templateUrl: "./git-command-log.component.html",
  styleUrl: "./git-command-log.component.css"
})
export class GitCommandLogComponent {
  private readonly context: IWindowPartContext = inject<IWindowPartContext>(WindowPartTokens.context);
  private readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  private readonly errors: ErrorHandler = inject(ErrorHandler);
  private readonly injector: Injector = inject(Injector);
  private readonly times: TimeFormatService = inject(TimeFormatService);
  private readonly list: Signal<ElementRef<HTMLElement> | undefined> = viewChild<ElementRef<HTMLElement>>("list");
  private readonly rows: Signal<readonly ElementRef<HTMLElement>[]> = viewChildren<ElementRef<HTMLElement>>("row");
  private reads = 0;
  private asks = 0;
  private height = 0;

  protected readonly resources: typeof Resources = Resources;
  protected readonly log: WritableSignal<GitCommandLog | null> = signal<GitCommandLog | null>(null);
  protected readonly readFailure: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly asked: WritableSignal<GitCommand | null> = signal<GitCommand | null>(null);
  protected readonly outputs: WritableSignal<ReadonlyMap<string, string>> = signal<ReadonlyMap<string, string>>(new Map<string, string>());
  protected readonly detailsGone: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly commands: Signal<readonly GitCommand[]> = computed(() => GitCommandLogComponent.withAsked(this.log()?.commands ?? [], this.asked()));

  public readonly instance: InputSignal<string> = input.required<string>();

  public constructor() {
    effect(onCleanup => {
      const folder: string = this.instance();
      untracked(() => {
        void this.watchAsync(folder);
        void this.readAsync(folder);
      });
      onCleanup(() => void this.unwatchAsync(folder));
    });
    effect(() => {
      const ask: GitCommandAsk | null = GitCommandLogs.ask();
      if (Object.isNull(ask) || Object.isNull(ask.commandId) || ask.folder !== this.instance())
        return;
      GitCommandLogs.take(ask);
      void this.showAsync(ask.commandId);
    });
    effect(() => {
      this.commands();
      untracked(() => {
        this.forgetGone();
        const list: HTMLElement | undefined = this.list()?.nativeElement;
        const atEnd: boolean = Object.isUndefined(list) || GitCommandLogComponent.endsIn(list, list.clientHeight);
        afterNextRender(() => this.keepEnd(atEnd), { injector: this.injector });
      });
    });
    effect(onCleanup => {
      const list: HTMLElement | undefined = this.list()?.nativeElement;
      if (Object.isUndefined(list))
        return;
      this.height = list.clientHeight;
      const observer: ResizeObserver = new ResizeObserver(() => this.keepEnd(GitCommandLogComponent.endsIn(list, this.height)));
      observer.observe(list);
      onCleanup(() => observer.disconnect());
    });
    inject(DestroyRef).onDestroy(this.client.onChanged(t => {
      if (t === this.instance())
        void this.readAsync(t);
    }));
  }

  protected timeOf(command: GitCommand): string {
    return this.times.time(command.at);
  }

  protected iconOf(command: GitCommand): string {
    return Object.isNull(command.exitCode) ? Resources.commandStoppedIcon : command.exitCode === 0 ? Resources.commandDoneIcon : Resources.commandFailedIcon;
  }

  protected toneOf(command: GitCommand): string {
    return Object.isNull(command.exitCode) ? "muted" : command.exitCode === 0 ? "ok" : "failure";
  }

  protected async toggleAsync(command: GitCommand): Promise<void> {
    if (this.outputs().has(command.id)) {
      this.outputs.update(shown => new Map<string, string>([...shown].filter(([id]) => id !== command.id)));
      return;
    }
    const details: GitCommandOutput | null | undefined = await this.readOutputAsync(command.id);
    // The row may have left the list meanwhile, and its answer with it.
    if (Object.isUndefined(details) || !this.commands().some(t => t.id === command.id))
      return;
    if (Object.isNull(details))
      this.detailsGone.set(true);
    else
      this.unfold(details);
  }

  // The asked command stands in its place by time when the log doesn't hold it, as for a clone that failed, whose folder has no log.
  private static withAsked(commands: readonly GitCommand[], asked: GitCommand | null): readonly GitCommand[] {
    if (Object.isNull(asked) || commands.some(t => t.id === asked.id))
      return commands;
    const next: number = commands.findIndex(t => t.at > asked.at);
    return next < 0 ? [...commands, asked] : [...commands.slice(0, next), asked, ...commands.slice(next)];
  }

  private static endsIn(list: HTMLElement, height: number): boolean {
    return list.scrollTop + height >= list.scrollHeight - Resources.commandLogEndSlack;
  }

  private keepEnd(atEnd: boolean): void {
    const list: HTMLElement | undefined = this.list()?.nativeElement;
    if (Object.isUndefined(list))
      return;
    if (atEnd && this.outputs().size === 0)
      list.scrollTop = list.scrollHeight;
    this.height = list.clientHeight;
  }

  // Only the last ask counts: an earlier one's late answer changes nothing, and a command that is gone leaves no other asked one in its place.
  private async showAsync(id: string): Promise<void> {
    const ask: number = ++this.asks;
    const details: GitCommandOutput | null | undefined = await this.readOutputAsync(id);
    if (ask !== this.asks || Object.isUndefined(details))
      return;
    this.asked.set(details?.command ?? null);
    this.detailsGone.set(Object.isNull(details));
    if (Object.isNull(details))
      return;
    this.unfold(details);
    afterNextRender(() => this.rows().find(t => t.nativeElement.dataset["command"] === id)?.nativeElement.scrollIntoView({ block: "start" }), { injector: this.injector });
  }

  // Null once the details are no longer kept, and nothing when the read failed.
  private async readOutputAsync(id: string): Promise<GitCommandOutput | null | undefined> {
    this.detailsGone.set(false);
    try {
      return await this.client.commandOutputAsync(id);
    }
    catch (error) {
      this.errors.handleError(error);
      return undefined;
    }
  }

  private unfold(details: GitCommandOutput): void {
    this.outputs.update(shown => new Map<string, string>([...shown, [details.command.id, details.output]]));
  }

  // A message goes with its row, so one nobody can fold any more doesn't keep the list from following new commands.
  private forgetGone(): void {
    const ids: ReadonlySet<string> = new Set(this.commands().map(t => t.id));
    if ([...this.outputs().keys()].some(t => !ids.has(t)))
      this.outputs.update(shown => new Map<string, string>([...shown].filter(([id]) => ids.has(id))));
  }

  private async watchAsync(folder: string): Promise<void> {
    try {
      await this.client.watchAsync(folder);
    }
    catch (error) {
      this.context.log(Resources.formatCommandLogWatchFailed(folder, GitViewStateService.messageOf(error)));
    }
  }

  private async unwatchAsync(folder: string): Promise<void> {
    try {
      await this.client.unwatchAsync(folder);
    }
    catch (error) {
      this.context.log(Resources.formatCommandLogUnwatchFailed(folder, GitViewStateService.messageOf(error)));
    }
  }

  private async readAsync(folder: string): Promise<void> {
    const read: number = ++this.reads;
    try {
      const log: GitCommandLog = await this.client.commandLogAsync(folder);
      if (read === this.reads) {
        this.log.set(log);
        this.readFailure.set(null);
      }
    }
    catch (error) {
      if (!GitRuntimeClient.isFailure(error))
        this.errors.handleError(error);
      else if (read === this.reads)
        this.readFailure.set(GitViewStateService.messageOf(error));
    }
  }
}
