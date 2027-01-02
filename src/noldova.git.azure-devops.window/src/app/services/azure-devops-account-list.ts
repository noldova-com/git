/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { type HostAccountList, type HostReference, RepositoryAccount, SignInState } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class AzureDevOpsAccountList {
  private static readonly lists: WeakMap<IWindowPartContext, WritableSignal<HostAccountList | null>> = new WeakMap();
  private static readonly followers: WeakMap<IWindowPartContext, Set<(before: HostAccountList | null, now: HostAccountList) => void>> = new WeakMap();

  public static of(context: IWindowPartContext): Signal<HostAccountList | null> {
    return AzureDevOpsAccountList.listOf(context).asReadonly();
  }

  public static isRestoring(context: IWindowPartContext): boolean {
    const list: HostAccountList | null = AzureDevOpsAccountList.listOf(context)();
    return !Object.isNull(list) && list.accounts.some(t => t.signIn.state === SignInState.Restoring);
  }

  public static show(context: IWindowPartContext, list: HostAccountList | null): void {
    AzureDevOpsAccountList.listOf(context).set(list);
  }

  // Tells each list the runtime sends, with the one known before it, or null when none was.
  public static follow(context: IWindowPartContext, changed: (before: HostAccountList | null, now: HostAccountList) => void): () => void {
    const followers: Set<typeof changed> = AzureDevOpsAccountList.followersOf(context);
    followers.add(changed);
    return () => void followers.delete(changed);
  }

  public static change(context: IWindowPartContext, list: HostAccountList): void {
    const before: HostAccountList | null = untracked(AzureDevOpsAccountList.listOf(context));
    AzureDevOpsAccountList.show(context, list);
    for (const changed of [...AzureDevOpsAccountList.followersOf(context)])
      changed(before, list);
  }

  public static isSignedInTo(list: HostAccountList, organization: string): boolean {
    return AzureDevOpsAccountList.loginsIn(list, organization).length > 0;
  }

  // Whether an account that what was read before may have been read with is no longer signed in to the organization. With no list known before, it may be.
  public static hasLost(before: HostAccountList | null, now: HostAccountList, organization: string | undefined): boolean {
    const logins: readonly (string | undefined)[] = AzureDevOpsAccountList.loginsIn(now, organization);
    return Object.isNull(before) || AzureDevOpsAccountList.loginsIn(before, organization).some(t => !logins.includes(t));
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

  private static followersOf(context: IWindowPartContext): Set<(before: HostAccountList | null, now: HostAccountList) => void> {
    const known = AzureDevOpsAccountList.followers.get(context);
    if (!Object.isUndefined(known))
      return known;
    const followers = new Set<(before: HostAccountList | null, now: HostAccountList) => void>();
    AzureDevOpsAccountList.followers.set(context, followers);
    return followers;
  }

  private static loginsIn(list: HostAccountList, organization: string | undefined): readonly (string | undefined)[] {
    return list.accounts.filter(t => !Object.isUndefined(organization) && t.place === Resources.formatPlace(organization) && t.signIn.state === SignInState.SignedIn)
      .map(t => t.signIn.account?.login);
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
