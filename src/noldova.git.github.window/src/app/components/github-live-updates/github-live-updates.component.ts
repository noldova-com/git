/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, DestroyRef, effect, inject, type OnInit, PendingTasks, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import { type IWindowPartContext, LinkPlace, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { type DeviceCode, HostEventsState, HostingProtocolException, HostSignIn, SignInState } from "@noldova/git.hosting.protocol";
import { ButtonComponent, ButtonVariant, ClipboardWriter, SpinnerComponent } from "@noldova/ui.components.angular";

import { SignInNotice } from "../../models/sign-in-notice.ts";
import { Resources } from "../../../resources.ts";

@Component({
  selector: "nol-git-github-live-updates",
  templateUrl: "./github-live-updates.component.html",
  styleUrl: "../github-sign-in/github-sign-in.component.css",
  imports: [ButtonComponent, SpinnerComponent]
})
export class GitHubLiveUpdatesComponent implements OnInit {
  private readonly now: WritableSignal<number> = signal<number>(Date.now());
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly clipboard: ClipboardWriter = inject(ClipboardWriter);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  private readonly tasks: PendingTasks = inject(PendingTasks);
  private events: number = 0;
  private isStateHeard: boolean = false;

  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;
  protected readonly signIn: WritableSignal<HostSignIn | null> = signal<HostSignIn | null>(null);
  protected readonly isOverLimit: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly isBusy: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly copiedCode: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly failure: WritableSignal<string | null> = signal<string | null>(null);

  public constructor() {
    effect(onCleanup => {
      if (this.signIn()?.state !== SignInState.Waiting)
        return;
      this.now.set(Date.now());
      const timer = setInterval(() => this.now.set(Date.now()), Resources.secondMilliseconds);
      onCleanup(() => clearInterval(timer));
    });
  }

  public ngOnInit(): void {
    this.destroyRef.onDestroy(this.context.onEvent(GitHubNames.eventsSignInChangedEvent, payload => this.changed(payload)));
    this.destroyRef.onDestroy(this.context.onEvent(GitHubNames.eventsChangedEvent, payload => this.stateChanged(payload)));
    void this.openAsync();
  }

  protected failureOf(signIn: HostSignIn): SignInNotice | null {
    return Object.isNull(signIn.failure) ? null : new SignInNotice(Resources.failureTitles[signIn.failure], Resources.failureHints[signIn.failure]);
  }

  protected remainingOf(code: DeviceCode): string {
    return Resources.formatWaiting(Math.max(0, Math.ceil((code.expiresAt - this.now()) / Resources.secondMilliseconds)));
  }

  protected async turnOnAsync(): Promise<void> {
    const done = this.tasks.add();
    try {
      const code = (await this.askAsync(GitHubNames.startEventsSignInMethod))?.deviceCode ?? null;
      if (!Object.isNull(code))
        await this.continueAsync(code);
    }
    finally {
      done();
    }
  }

  protected async cancelAsync(): Promise<void> {
    await this.askAsync(GitHubNames.cancelEventsSignInMethod);
  }

  protected async turnOffAsync(): Promise<void> {
    await this.askAsync(GitHubNames.signOutEventsMethod);
  }

  protected async continueAsync(code: DeviceCode): Promise<void> {
    await this.copyAsync(code.userCode);
    const done = this.tasks.add();
    try {
      await this.context.openLinkAsync(code.verificationUri, { place: LinkPlace.System });
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatLinkFailed(code.verificationUri, String(error)));
      this.failure.set(Resources.linkNotOpened);
    }
    finally {
      done();
    }
  }

  protected async copyAsync(userCode: string): Promise<void> {
    const done = this.tasks.add();
    try {
      this.copiedCode.set(await this.clipboard.writeTextAsync(userCode) ? userCode : null);
    }
    finally {
      done();
    }
  }

  private async openAsync(): Promise<void> {
    const done = this.tasks.add();
    try {
      if (!Object.isNull(await this.askAsync(GitHubNames.readEventsSignInMethod)))
        await this.readStateAsync();
    }
    finally {
      done();
    }
  }

  private async readStateAsync(): Promise<void> {
    try {
      const answer: unknown = await this.context.requestAsync(GitHubNames.readEventsStateMethod, null);
      if (!this.isStateHeard && !Object.isNull(answer))
        this.isOverLimit.set(HostEventsState.fromJson(answer).isOverLimit);
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.readEventsStateMethod, String(error)));
    }
  }

  private stateChanged(payload: unknown): void {
    try {
      this.isOverLimit.set(HostEventsState.fromJson(payload).isOverLimit);
      this.isStateHeard = true;
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatEventUnread(GitHubNames.eventsChangedEvent, String(error)));
    }
  }

  private changed(payload: unknown): void {
    let next: HostSignIn;
    try {
      next = HostSignIn.fromJson(payload);
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatEventUnread(GitHubNames.eventsSignInChangedEvent, String(error)));
      return;
    }
    this.events++;
    const shown: HostSignIn | null = this.signIn();
    if (Object.isNull(shown))
      return;
    if (next.state !== shown.state)
      this.failure.set(null);
    this.signIn.set(next);
  }

  private async askAsync(method: string): Promise<HostSignIn | null> {
    const done = this.tasks.add();
    const events: number = this.events;
    this.isBusy.set(true);
    this.failure.set(null);
    try {
      const answer: unknown = await this.context.requestAsync(method, null);
      const signIn: HostSignIn | null = Object.isNull(answer) ? null : HostSignIn.fromJson(answer);
      if (this.events === events || Object.isNull(signIn) || Object.isNull(this.signIn()))
        this.signIn.set(signIn);
      return signIn;
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(method, String(error)));
      if (!Object.isNull(this.signIn()))
        this.failure.set(Resources.liveUpdatesUnanswered);
      return null;
    }
    finally {
      this.isBusy.set(false);
      done();
    }
  }
}
