/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { SignInState } from "@noldova/git.hosting.protocol";
import { GitDetailView } from "@noldova/git.window";

import { AzureDevOpsAccountList } from "./azure-devops-account-list.ts";
import { SignInEvents } from "./sign-in-events.ts";

export class SignedInDetailView<T> extends GitDetailView<T> {
  public readonly choice: Signal<T | null>;
  private readonly signIns: IWindowPartContext;
  private readonly organizationOf: (choice: T) => string;
  private readonly withheld: WritableSignal<T | null> = signal<T | null>(null);

  public constructor(context: IWindowPartContext, view: string, instance: string, titleOf: (choice: T) => string, organizationOf: (choice: T) => string) {
    super(context, view, instance, titleOf);
    this.signIns = context;
    this.organizationOf = organizationOf;
    this.choice = computed(() => {
      const shown: T | null = this.shown();
      return shown === this.withheld() ? null : shown;
    });
  }

  public override listen(): () => void {
    const withdrawClosed: () => void = super.listen();
    const withdrawSignIns: () => void = SignInEvents.follow(this.signIns, signIn => {
      if (signIn.state !== SignInState.Waiting)
        this.withheld.set(untracked(this.shown));
    });
    // The view keeps a choice while its page isn't in front, also after the page read again or closed, so what it shows is what it hides.
    const withdrawAccounts: () => void = AzureDevOpsAccountList.follow(this.signIns, (before, now) => {
      const shown: T | null = untracked(this.shown);
      if (!Object.isNull(shown) && AzureDevOpsAccountList.hasLost(before, now, this.organizationOf(shown)))
        this.withheld.set(shown);
    });
    return () => {
      withdrawClosed();
      withdrawSignIns();
      withdrawAccounts();
    };
  }
}
