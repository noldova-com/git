/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostReference, HostReferenceList, PullRequestFollow } from "@noldova/git.hosting.protocol";

import { FollowedPullRequest } from "../../src/app/services/followed-pull-request.ts";

export class FollowedRow {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly isShown: WritableSignal<boolean> = signal<boolean>(true);
  public readonly reference: WritableSignal<HostReference | null> = signal<HostReference | null>(null);
  public answerAsync: () => Promise<JsonValue> = () => Promise.resolve(FollowedRow.listOf());
  public changes: number = 0;
  public isLive: () => boolean = () => false;
  private injector: EnvironmentInjector | null = null;

  public static referenceTo(number: number, owner: string = "example-owner"): HostReference {
    return new HostReference("git-github", owner, "example-repository", number);
  }

  public static listOf(...references: HostReference[]): JsonValue {
    return new HostReferenceList(references).toJson();
  }

  public get follows(): readonly PullRequestFollow[] {
    return this.context.callsOf("requestAsync").map(t => PullRequestFollow.fromJson(t[1]));
  }

  public get numbers(): string {
    return this.follows.map(t => t.references.map(u => u.number).join() || "none").join(" ");
  }

  public open(): this {
    this.context.answer("requestAsync", () => this.answerAsync());
    this.injector = createEnvironmentInjector([{ provide: WindowPartTokens.context, useValue: this.context }, { provide: WindowPartTokens.shown, useValue: this.isShown }],
      TestBed.inject(EnvironmentInjector));
    this.isLive = runInInjectionContext(this.injector, () => FollowedPullRequest.follow(this.reference, () => void this.changes++));
    return this;
  }

  public async showAsync(reference: HostReference | null): Promise<void> {
    this.reference.set(reference);
    await this.settleAsync();
  }

  public async settleAsync(): Promise<void> {
    TestBed.tick();
    await new Promise<void>(resolve => setTimeout(resolve));
  }

  public tell(...references: HostReference[]): void {
    this.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, FollowedRow.listOf(...references));
  }

  public tellLive(...references: HostReference[]): void {
    this.context.raiseEvent(GitHubNames.livePullRequestsChangedEvent, FollowedRow.listOf(...references));
  }

  public async closeAsync(): Promise<void> {
    this.injector?.destroy();
    this.injector = null;
    await new Promise<void>(resolve => setTimeout(resolve));
  }
}
