/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DestroyRef, effect, type EffectRef, EnvironmentInjector, inject, type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { JsonException, type JsonValue } from "@noldova/context.json";
import { type IWindowPartContext, WindowException, WindowPartTokens } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostingProtocolException, type HostReference, HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class FollowedPullRequest {
  private static readonly connections: WeakMap<IWindowPartContext, WritableSignal<number>> = new WeakMap();
  private static followers: number = 0;
  private readonly context: IWindowPartContext = inject(WindowPartTokens.context);
  private readonly isShown: Signal<boolean> = inject(WindowPartTokens.shown);
  private readonly isVisible: WritableSignal<boolean> = signal<boolean>(!document.hidden);
  private readonly follower: string = Resources.formatFollower(++FollowedPullRequest.followers);
  private readonly changed: () => void;
  private current: HostReference | null = null;
  private asked: Promise<void> = Promise.resolve();

  private constructor(reference: Signal<HostReference | null>, changed: () => void) {
    this.changed = changed;
    const connection: Signal<number> = FollowedPullRequest.connectionOf(this.context);
    const seen = (): void => this.isVisible.set(!document.hidden);
    document.addEventListener("visibilitychange", seen);
    const unlisten: () => void = this.context.onEvent(GitHubNames.pullRequestsChangedEvent, payload => this.hear(payload));
    const following: EffectRef = effect(() => {
      connection();
      const shown: HostReference | null = this.isShown() && this.isVisible() ? reference() : null;
      untracked(() => this.show(shown));
    }, { injector: inject(EnvironmentInjector) });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener("visibilitychange", seen);
      unlisten();
      following.destroy();
      this.show(null);
    });
  }

  public static follow(reference: Signal<HostReference | null>, changed: () => void): void {
    new FollowedPullRequest(reference, changed);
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
    const ask = (): Promise<void> => this.askAsync(reference);
    this.asked = this.asked.then(ask, ask);
  }

  private async askAsync(reference: HostReference | null): Promise<void> {
    if (this.current !== reference)
      return;
    try {
      const follow = new PullRequestFollow(this.follower, Object.isNull(reference) ? [] : [reference], !Object.isNull(reference));
      const live = HostReferenceList.fromJson(await this.context.requestAsync(GitHubNames.followPullRequestsMethod, follow.toJson()));
      if (this.current === reference && this.isAmong(live))
        this.changed();
    }
    catch (error) {
      if (!(error instanceof WindowException || error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatRequestFailed(GitHubNames.followPullRequestsMethod, String(error)));
    }
  }

  private hear(payload: JsonValue): void {
    let list: HostReferenceList;
    try {
      list = HostReferenceList.fromJson(payload);
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatEventUnread(GitHubNames.pullRequestsChangedEvent, String(error)));
      return;
    }
    if (this.isAmong(list))
      this.changed();
  }

  private isAmong(list: HostReferenceList): boolean {
    const shown: string | undefined = this.current?.text.toLowerCase();
    return list.references.some(t => t.text.toLowerCase() === shown);
  }
}
