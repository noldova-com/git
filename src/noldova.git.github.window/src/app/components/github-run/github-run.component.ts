/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, effect, inject, input, type InputSignal, PendingTasks, type Signal, signal, untracked,
  type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { CheckState, type HostAccountList, type HostActivityReference, type HostReference, type HostRun, HostRunDetail, type HostRunJob,
  type HostRunStep, SignInState } from "@noldova/git.hosting.protocol";
import { CheckPoll } from "@noldova/git.window";
import { ButtonComponent, ButtonVariant, SpinnerComponent, TooltipDirective } from "@noldova/ui.components.angular";

import { RunDocument } from "../../models/run-document.ts";
import type { RunJobLink } from "../../models/run-job-link.ts";
import { RunStepsChoice } from "../../models/run-steps-choice.ts";
import { AccountSettings } from "../../services/account-settings.ts";
import { GitHubAccountList } from "../../services/github-account-list.ts";
import { RunPages } from "../../services/run-pages.ts";
import { Resources } from "../../../resources.ts";
import { GitHubRunLogComponent } from "../github-run-log/github-run-log.component.ts";

@Component({
  selector: "nol-git-github-run",
  templateUrl: "./github-run.component.html",
  styleUrl: "./github-run.component.css",
  imports: [ButtonComponent, GitHubRunLogComponent, SpinnerComponent, TooltipDirective]
})
export class GitHubRunComponent {
  private static readonly FIRST_SHOWN: readonly CheckState[] = [CheckState.Failed, CheckState.Running];

  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly tasks: PendingTasks = inject(PendingTasks);
  private readonly poll: CheckPoll = new CheckPoll();
  private readonly attempt: WritableSignal<number> = signal<number>(0);
  private readonly accounts: Signal<HostAccountList | null> = GitHubAccountList.of(this.context);
  private readonly link: Signal<RunJobLink | null> = RunPages.chosenIn(this.context);
  private readonly picked: WritableSignal<string | null> = signal<string | null>(null);
  private readonly now: WritableSignal<number> = signal<number>(Date.now());
  private endedReads: number = 0;

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly states: typeof CheckState = CheckState;
  protected readonly reference: Signal<HostActivityReference | null> = computed(() => RunDocument.referenceOf(this.instance()));
  protected readonly detail: WritableSignal<HostRunDetail | null> = signal<HostRunDetail | null>(null);
  protected readonly isMissing: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly hasFailed: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly steps: WritableSignal<RunStepsChoice> = signal<RunStepsChoice>(new RunStepsChoice());
  protected readonly isSignedOut: Signal<boolean> = computed(() => {
    const accounts: HostAccountList | null = this.accounts();
    const place: string | null | undefined = this.reference()?.place;
    return !Object.isNull(accounts) && !Object.isUndefined(place) && !accounts.accounts.some(t => t.place === place && t.signIn.state === SignInState.SignedIn);
  });
  protected readonly notShown: Signal<string> = computed(() => {
    const place: string | null = this.reference()?.place ?? null;
    const signedIn = this.accounts()?.accounts.filter(t => t.place === place && t.signIn.state === SignInState.SignedIn) ?? [];
    return Resources.formatRunNotShown(signedIn.length === 1 ? signedIn[0]?.signIn.account?.login ?? null : null);
  });
  protected readonly job: Signal<HostRunJob | null> = computed(() => {
    const jobs: readonly HostRunJob[] = this.detail()?.jobs ?? [];
    const picked: string | null = this.picked();
    return jobs.find(t => t.id === picked) ?? GitHubRunComponent.firstOf(jobs);
  });

  public readonly instance: InputSignal<string> = input.required<string>();

  public constructor() {
    effect(() => {
      const link: RunJobLink | null = this.link();
      if (!Object.isNull(link) && RunDocument.instanceOf(link.run) === this.instance())
        this.picked.set(link.job);
    });
    effect(onCleanup => {
      this.attempt();
      const reference: HostActivityReference | null = this.isSignedOut() ? null : this.reference();
      let isCurrent = true;
      onCleanup(() => {
        isCurrent = false;
        this.poll.stop();
      });
      untracked(() => {
        this.detail.set(null);
        this.isMissing.set(false);
        this.hasFailed.set(false);
        this.endedReads = 0;
        if (!Object.isNull(reference))
          this.poll.followWhile(() => this.readAsync(reference, () => isCurrent), () => true);
      });
    });
    effect(onCleanup => {
      const run: HostRun | undefined = this.detail()?.run;
      if (Object.isUndefined(run))
        return;
      const timer = setInterval(() => this.now.set(Date.now()), Object.isNull(run.finishedAt) ? Resources.secondMilliseconds : Resources.minuteTick);
      onCleanup(() => clearInterval(timer));
    });
  }

  protected retry(): void {
    this.attempt.update(t => t + 1);
  }

  protected signIn(): void {
    AccountSettings.open(this.context);
  }

  protected pick(job: HostRunJob): void {
    this.picked.set(job.id);
  }

  protected turn(job: HostRunJob, step: HostRunStep): void {
    this.steps.update(t => t.turn(job, step));
  }

  protected canOpen(step: HostRunStep): boolean {
    return RunStepsChoice.canOpen(step);
  }

  protected labelOf(state: CheckState, isCancelled: boolean): string {
    return isCancelled ? Resources.cancelledLabel : Resources.checkLabels[state];
  }

  protected elapsedOf(part: HostRunJob | HostRunStep): string | null {
    if (Object.isNull(part.startedAt) || !(part.state === CheckState.Running || !Object.isNull(part.finishedAt)) || (part.state === CheckState.Neutral && !part.isCancelled))
      return null;
    return Resources.formatElapsed((part.finishedAt ?? this.now()) - part.startedAt);
  }

  protected startedOf(detail: HostRunDetail): string {
    return Resources.formatStarted(this.now() - detail.run.startedAt, detail.run.author?.login ?? null);
  }

  protected runElapsedOf(detail: HostRunDetail): string {
    const { startedAt, finishedAt } = detail.run;
    return Resources.formatRunElapsed((finishedAt ?? this.now()) - startedAt, !Object.isNull(finishedAt));
  }

  protected pageOf(reference: HostActivityReference): string {
    return Resources.formatRunPage(reference.place ?? Resources.gitHubHost, reference.owner, reference.repository, reference.id);
  }

  protected pullRequestPageOf(pull: HostReference): string {
    return Resources.formatGitHubPullAddress(pull.place ?? Resources.gitHubHost, pull.owner, pull.repository, pull.number);
  }

  protected async openAsync(url: string): Promise<void> {
    const done = this.tasks.add();
    try {
      await this.context.openLinkAsync(url);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatLinkFailed(url, String(error)));
    }
    finally {
      done();
    }
  }

  private async readAsync(reference: HostActivityReference, isCurrent: () => boolean): Promise<WindowException | null> {
    const done = this.tasks.add();
    try {
      const read = await this.context.requestAsync(GitHubNames.readRunDetailMethod, reference.toJson());
      if (!isCurrent())
        return null;
      this.show(Object.isNull(read) ? null : HostRunDetail.fromJson(read));
      return null;
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.readRunDetailMethod, String(error)));
      if (isCurrent() && Object.isNull(this.detail())) {
        this.hasFailed.set(true);
        this.poll.stop();
      }
      return error;
    }
    finally {
      done();
    }
  }

  private show(detail: HostRunDetail | null): void {
    if (Object.isNull(detail)) {
      this.isMissing.set(Object.isNull(this.detail()));
      this.poll.stop();
      return;
    }
    this.now.set(Date.now());
    this.detail.set(detail);
    if (Object.isNull(detail.run.finishedAt))
      return;
    this.endedReads++;
    if (this.endedReads > 1 || detail.jobs.every(t => !GitHubRunComponent.isPending(t.state)))
      this.poll.stop();
  }

  private static firstOf(jobs: readonly HostRunJob[]): HostRunJob | null {
    for (const state of GitHubRunComponent.FIRST_SHOWN) {
      const found: HostRunJob | undefined = jobs.find(t => t.state === state);
      if (!Object.isUndefined(found))
        return found;
    }
    return jobs[0] ?? null;
  }

  private static isPending(state: CheckState): boolean {
    return state === CheckState.Queued || state === CheckState.Running;
  }
}
