/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, untracked, type WritableSignal } from "@angular/core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { HostAccountList, SignInState } from "@noldova/git.hosting.protocol";
import type { GitRemote } from "@noldova/git.protocol";

import type { IRemotePlace } from "../interfaces/i-remote-place.ts";
import { EnterpriseEntry } from "../models/enterprise-entry.ts";
import { Resources } from "../../resources.ts";

export class GitHubAccountList {
  private static readonly lists: WeakMap<IWindowPartContext, WritableSignal<HostAccountList | null>> = new WeakMap();
  private static readonly followers: WeakMap<IWindowPartContext, Set<(before: HostAccountList | null, now: HostAccountList) => void>> = new WeakMap();

  public static of(context: IWindowPartContext): Signal<HostAccountList | null> {
    return GitHubAccountList.listOf(context).asReadonly();
  }

  public static gitHubOf(list: HostAccountList): HostAccountList {
    return new HostAccountList(list.accounts.filter(t => Object.isNull(t.place)), undefined, list.notKept);
  }

  public static enterpriseOf(list: HostAccountList): readonly EnterpriseEntry[] {
    return list.accounts.flatMap(t => Object.isNull(t.place) ? [] : [new EnterpriseEntry(t.id, t.place, t.signIn)]);
  }

  public static placeOf(remote: IRemotePlace): string | null {
    return Object.isNull(remote.host) || remote.host === Resources.gitHubHost ? null : remote.host.toLowerCase();
  }

  public static claims(list: HostAccountList | null, remote: GitRemote): boolean {
    if (remote.host === Resources.gitHubHost)
      return true;
    const place: string | null = GitHubAccountList.placeOf(remote);
    return !Object.isNull(place) && !Object.isNull(list) && list.accounts.some(t => t.place === place && t.signIn.state === SignInState.SignedIn);
  }

  public static isRestoring(context: IWindowPartContext): boolean {
    const list: HostAccountList | null = GitHubAccountList.listOf(context)();
    return !Object.isNull(list) && list.accounts.some(t => t.signIn.state === SignInState.Restoring);
  }

  public static show(context: IWindowPartContext, list: HostAccountList | null): void {
    GitHubAccountList.listOf(context).set(list);
  }

  // Tells each list the runtime sends, with the one known before it, or null when none was.
  public static follow(context: IWindowPartContext, changed: (before: HostAccountList | null, now: HostAccountList) => void): () => void {
    const followers: Set<typeof changed> = GitHubAccountList.followersOf(context);
    followers.add(changed);
    return () => void followers.delete(changed);
  }

  public static change(context: IWindowPartContext, list: HostAccountList): void {
    const before: HostAccountList | null = untracked(GitHubAccountList.listOf(context));
    GitHubAccountList.show(context, list);
    for (const changed of [...GitHubAccountList.followersOf(context)])
      changed(before, list);
  }

  // Whether an account that what was read before may have been read with is no longer signed in to the server. With no list known before, it may be.
  public static hasLost(before: HostAccountList | null, now: HostAccountList, place: string | null | undefined): boolean {
    const logins: readonly (string | undefined)[] = GitHubAccountList.loginsIn(now, place);
    return Object.isNull(before) || GitHubAccountList.loginsIn(before, place).some(t => !logins.includes(t));
  }

  private static followersOf(context: IWindowPartContext): Set<(before: HostAccountList | null, now: HostAccountList) => void> {
    const known = GitHubAccountList.followers.get(context);
    if (!Object.isUndefined(known))
      return known;
    const followers = new Set<(before: HostAccountList | null, now: HostAccountList) => void>();
    GitHubAccountList.followers.set(context, followers);
    return followers;
  }

  private static loginsIn(list: HostAccountList, place: string | null | undefined): readonly (string | undefined)[] {
    return list.accounts.filter(t => t.place === place && t.signIn.state === SignInState.SignedIn).map(t => t.signIn.account?.login);
  }

  private static listOf(context: IWindowPartContext): WritableSignal<HostAccountList | null> {
    const known: WritableSignal<HostAccountList | null> | undefined = GitHubAccountList.lists.get(context);
    if (!Object.isUndefined(known))
      return known;
    const list: WritableSignal<HostAccountList | null> = signal<HostAccountList | null>(null);
    GitHubAccountList.lists.set(context, list);
    return list;
  }
}
