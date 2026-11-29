/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { type HostAccountList, type HostReference, RepositoryAccount, SignInState } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class AzureDevOpsAccountList {
  private static readonly lists: WeakMap<IWindowPartContext, WritableSignal<HostAccountList | null>> = new WeakMap();
  private static readonly picks: WeakMap<IWindowPartContext, WritableSignal<number>> = new WeakMap();

  public static of(context: IWindowPartContext): Signal<HostAccountList | null> {
    return AzureDevOpsAccountList.listOf(context).asReadonly();
  }

  public static show(context: IWindowPartContext, list: HostAccountList | null): void {
    AzureDevOpsAccountList.listOf(context).set(list);
  }

  public static picksOf(context: IWindowPartContext): Signal<number> {
    return AzureDevOpsAccountList.pickCountOf(context).asReadonly();
  }

  public static notePick(context: IWindowPartContext): void {
    AzureDevOpsAccountList.pickCountOf(context).update(t => t + 1);
  }

  public static isSignedInTo(list: HostAccountList, organization: string): boolean {
    const place: string = Resources.formatPlace(organization);
    return list.accounts.some(t => t.signIn.state === SignInState.SignedIn && t.place === place);
  }

  public static async readLoginAsync(context: IWindowPartContext, list: HostAccountList, organization: string): Promise<string | null> {
    const id: number | null = RepositoryAccount.fromJson(await context.requestAsync(AzureDevOpsNames.readOrganizationAccountMethod, { organization })).account;
    return AzureDevOpsAccountList.loginOf(list, id);
  }

  public static async readReferenceLoginAsync(context: IWindowPartContext, list: HostAccountList, reference: HostReference): Promise<string | null> {
    const id: number | null = RepositoryAccount.fromJson(await context.requestAsync(AzureDevOpsNames.readReferenceAccountMethod, reference.toJson())).account;
    return AzureDevOpsAccountList.loginOf(list, id);
  }

  private static loginOf(list: HostAccountList, id: number | null): string | null {
    return list.accounts.find(t => t.id === id)?.signIn.account?.login ?? null;
  }

  private static pickCountOf(context: IWindowPartContext): WritableSignal<number> {
    const known: WritableSignal<number> | undefined = AzureDevOpsAccountList.picks.get(context);
    if (!Object.isUndefined(known))
      return known;
    const picks: WritableSignal<number> = signal(0);
    AzureDevOpsAccountList.picks.set(context, picks);
    return picks;
  }

  private static listOf(context: IWindowPartContext): WritableSignal<HostAccountList | null> {
    const known: WritableSignal<HostAccountList | null> | undefined = AzureDevOpsAccountList.lists.get(context);
    if (!Object.isUndefined(known))
      return known;
    const list: WritableSignal<HostAccountList | null> = signal<HostAccountList | null>(null);
    AzureDevOpsAccountList.lists.set(context, list);
    return list;
  }
}
