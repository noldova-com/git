/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import timers from "node:timers/promises";

import "@noldova/context.core";
import { type HostSignIn, SignInState } from "@noldova/git.hosting.protocol";
import { GitHubAccessGrant, type GitHubAccessQuery, GitHubAccessRefusal, type IGitHubAccess } from "@noldova/git.github.protocol";

import type { RemoteUser } from "../models/remote-user.ts";
import { Resources } from "../resources.ts";

interface IAccessSignIn {
  readonly current: HostSignIn;
  readonly token: string | null;
  readonly keptUnreadable: boolean;
}

interface IAccessFolders {
  userOfAsync(folder: string, remote: string, host: string, path: string, signal: AbortSignal): Promise<RemoteUser | null>;
}

interface IAccessAccounts {
  readonly first: IAccessSignIn;
  readonly restored: Promise<void>;
  readonly isRestoring: boolean;
  accountForAsync(host: string, path: string, signal: AbortSignal, user?: RemoteUser | null): Promise<number | null>;
  signInOf(id: number): IAccessSignIn;
}

export class GitHubAccess implements IGitHubAccess {
  private readonly accounts: IAccessAccounts;
  private readonly folders: IAccessFolders;
  private readonly patience: number;

  public constructor(accounts: IAccessAccounts, folders: IAccessFolders, patience: number = Resources.keyringPatience) {
    this.accounts = accounts;
    this.folders = folders;
    this.patience = patience;
  }

  public async accessAsync(signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal> {
    signal.throwIfAborted();
    await this.waitForKeyringAsync(signal);
    return GitHubAccess.answerOf(this.accounts.first);
  }

  public async accessForAsync(repository: GitHubAccessQuery, signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal> {
    signal.throwIfAborted();
    if (repository.host.toLowerCase() !== Resources.host)
      return new GitHubAccessRefusal(Resources.accessOtherHostReason);
    await this.waitForKeyringAsync(signal);
    const user: RemoteUser | null = Object.isNull(repository.folder) ? null
      : await this.folders.userOfAsync(repository.folder, repository.remote ?? Resources.originRemote, repository.host, repository.path, signal);
    const id: number | null = await this.accounts.accountForAsync(repository.host, repository.path, signal, user);
    if (Object.isNull(id) && this.accounts.isRestoring)
      return new GitHubAccessRefusal(Resources.accessRestoringReason);
    return GitHubAccess.answerOf(Object.isNull(id) ? this.accounts.first : this.accounts.signInOf(id));
  }

  private async waitForKeyringAsync(signal: AbortSignal): Promise<void> {
    const answered: AbortController = new AbortController();
    try {
      await Promise.race([this.accounts.restored,
        timers.setTimeout(this.patience, undefined, { signal: AbortSignal.any([signal, answered.signal]) }).catch(() => undefined)]);
    }
    finally {
      answered.abort();
    }
    signal.throwIfAborted();
  }

  private static answerOf(signIn: IAccessSignIn): GitHubAccessGrant | GitHubAccessRefusal {
    const current = signIn.current;
    const token = signIn.token;
    if (!Object.isNull(current.account) && !Object.isNull(token))
      return new GitHubAccessGrant(token, current.account.login, Resources.host);
    if (current.state === SignInState.Restoring)
      return new GitHubAccessRefusal(Resources.accessRestoringReason);
    if (current.state === SignInState.Waiting)
      return new GitHubAccessRefusal(Resources.accessWaitingReason);
    return new GitHubAccessRefusal(signIn.keptUnreadable ? Resources.accessUnreadableReason : Resources.accessSignedOutReason);
  }
}
