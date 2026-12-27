/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, type EffectRef, EnvironmentInjector, inject, type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostingProtocolException, type HostReference, HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import { PullRequestEvents } from "./pull-request-events.ts";

export class FollowedPullRequest {
  private static readonly connections: WeakMap<IWindowPartContext, WritableSignal<number>> = new WeakMap();
  private static followers: number = 0;
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly isShown: Signal<boolean> = inject(WindowPartTokens.shown);
  private readonly isVisible: WritableSignal<boolean> = signal<boolean>(!document.hidden);
  private readonly follower: string = Resources.formatFollower(++FollowedPullRequest.followers);
  private readonly changed: () => void;
  private current: HostReference | null = null;
  private isLive: boolean = false;
  private asked: Promise<void> = Promise.resolve();

  private constructor(reference: Signal<HostReference | null>, changed: () => void) {
    this.changed = changed;
    const connection: Signal<number> = FollowedPullRequest.connectionOf(this.context);
    const seen = (): void => this.isVisible.set(!document.hidden);
    document.addEventListener("visibilitychange", seen);
    const unlisten: () => void = PullRequestEvents.follow(this.context, t => {
      if (this.isAmong(t))
        this.changed();
    });
    const unlistenLive: () => void = PullRequestEvents.followLive(this.context, t => {
      this.isLive = this.isAmong(t);
    });
    const following: EffectRef = effect(() => {
      connection();
      const shown: HostReference | null = this.isShown() && this.isVisible() ? reference() : null;
      untracked(() => this.show(shown));
    }, { injector: inject(EnvironmentInjector) });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener("visibilitychange", seen);
      unlisten();
      unlistenLive();
      following.destroy();
      this.show(null);
    });
  }

  public static follow(reference: Signal<HostReference | null>, changed: () => void): () => boolean {
    const followed = new FollowedPullRequest(reference, changed);
    return () => followed.isLive;
  }

  public static reconnected(context: IWindowPartContext): void {
    FollowedPullRequest.connectionOf(context).update(t => t + 1);
  }

  private static connectionOf(context: IWindowPartContext): WritableSignal<number> {
    let connection: WritableSignal<number> | undefined = FollowedPullRequest.connections.get(context);
    if (Object.isUndefined(connection)) {
      connection = signal<number>(0);
      FollowedPullRequest.connections.set(context, connection);
    }
    return connection;
  }

  private show(reference: HostReference | null): void {
    if (Object.isNull(reference) && Object.isNull(this.current))
      return;
    this.current = reference;
    this.isLive = false;
    const ask = (): Promise<void> => this.askAsync(reference);
    this.asked = this.asked.then(ask, ask);
  }

  private async askAsync(reference: HostReference | null): Promise<void> {
    if (this.current !== reference)
      return;
    try {
      const follow = new PullRequestFollow(this.follower, Object.isNull(reference) ? [] : [reference], !Object.isNull(reference));
      const live = HostReferenceList.fromJson(await this.context.requestAsync(GitHubNames.followPullRequestsMethod, follow.toJson()));
      if (this.current !== reference)
        return;
      this.isLive = this.isAmong(live.references);
      if (this.isLive)
        this.changed();
    }
    catch (error) {
      if (!(error instanceof WindowException || error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.followPullRequestsMethod, String(error)));
    }
  }

  private isAmong(references: readonly HostReference[]): boolean {
    const shown: string | undefined = this.current?.text.toLowerCase();
    return references.some(t => t.text.toLowerCase() === shown);
  }
}
