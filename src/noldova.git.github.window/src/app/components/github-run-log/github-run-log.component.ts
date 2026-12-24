/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, effect, inject, input, type InputSignal, output, type OutputEmitterRef, PendingTasks, type Signal, signal, untracked,
  type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { type HostActivityReference, HostStepLog, StepLogOutcome, StepLogQuery } from "@noldova/git.hosting.protocol";
import { ButtonComponent, ButtonVariant, SpinnerComponent, VirtualListComponent, VirtualListKind, VirtualRowDirective } from "@noldova/ui.components.angular";

import { ShownLog } from "../../models/shown-log.ts";
import { Resources } from "../../../resources.ts";

@Component({
  selector: "nol-git-github-run-log",
  templateUrl: "./github-run-log.component.html",
  styleUrl: "./github-run-log.component.css",
  imports: [ButtonComponent, SpinnerComponent, VirtualListComponent, VirtualRowDirective]
})
export class GitHubRunLogComponent {
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly tasks: PendingTasks = inject(PendingTasks);
  private readonly attempt: WritableSignal<number> = signal<number>(0);

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly feed: VirtualListKind = VirtualListKind.Feed;
  protected readonly answer: WritableSignal<HostStepLog | null> = signal<HostStepLog | null>(null);
  protected readonly hasFailed: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly log: Signal<ShownLog | null> = computed(() => {
    const answer: HostStepLog | null = this.answer();
    return Object.isNull(answer) || Object.isNull(answer.text) ? null : new ShownLog(answer);
  });
  protected readonly note: Signal<string | null> = computed(() => {
    const outcome: StepLogOutcome | undefined = this.answer()?.outcome;
    return Object.isUndefined(outcome) ? null : Resources.logNotes[outcome];
  });
  protected readonly opens: Signal<boolean> = computed(() => {
    const outcome: StepLogOutcome | undefined = this.answer()?.outcome;
    return outcome === StepLogOutcome.End || outcome === StepLogOutcome.TooLarge || outcome === StepLogOutcome.Elsewhere;
  });

  public readonly run: InputSignal<HostActivityReference> = input.required<HostActivityReference>();
  public readonly job: InputSignal<string> = input.required<string>();
  public readonly step: InputSignal<number> = input.required<number>();
  public readonly label: InputSignal<string> = input.required<string>();
  public readonly opened: OutputEmitterRef<void> = output<void>();

  public constructor() {
    effect(onCleanup => {
      this.attempt();
      const query: StepLogQuery = new StepLogQuery(this.run(), this.job(), this.step());
      let isCurrent = true;
      onCleanup(() => {
        isCurrent = false;
      });
      untracked(() => {
        this.answer.set(null);
        this.hasFailed.set(false);
        void this.readAsync(query, () => isCurrent);
      });
    });
  }

  protected retry(): void {
    this.attempt.update(t => t + 1);
  }

  private async readAsync(query: StepLogQuery, isCurrent: () => boolean): Promise<void> {
    const done = this.tasks.add();
    try {
      const read = await this.context.requestAsync(GitHubNames.readStepLogMethod, query.toJson());
      if (!isCurrent())
        return;
      if (Object.isNull(read))
        this.hasFailed.set(true);
      else
        this.answer.set(HostStepLog.fromJson(read));
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.readStepLogMethod, String(error)));
      if (isCurrent())
        this.hasFailed.set(true);
    }
    finally {
      done();
    }
  }
}
