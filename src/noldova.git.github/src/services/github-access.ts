/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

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
  accountForAsync(host: string, path: string, signal: AbortSignal, user?: RemoteUser | null): Promise<number | null>;
  signInOf(id: number): IAccessSignIn;
}

export class GitHubAccess implements IGitHubAccess {
  private readonly accounts: IAccessAccounts;
  private readonly folders: IAccessFolders;

  public constructor(accounts: IAccessAccounts, folders: IAccessFolders) {
    this.accounts = accounts;
    this.folders = folders;
  }

  public accessAsync(signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal> {
    return signal.aborted ? Promise.reject(signal.reason) : Promise.resolve(GitHubAccess.answerOf(this.accounts.first));
  }

  public async accessForAsync(repository: GitHubAccessQuery, signal: AbortSignal): Promise<GitHubAccessGrant | GitHubAccessRefusal> {
    signal.throwIfAborted();
    if (repository.host.toLowerCase() !== Resources.host)
      return new GitHubAccessRefusal(Resources.accessOtherHostReason);
    const user: RemoteUser | null = Object.isNull(repository.folder) ? null
      : await this.folders.userOfAsync(repository.folder, repository.remote ?? Resources.originRemote, repository.host, repository.path, signal);
    const id: number | null = await this.accounts.accountForAsync(repository.host, repository.path, signal, user);
    return GitHubAccess.answerOf(Object.isNull(id) ? this.accounts.first : this.accounts.signInOf(id));
  }

  private static answerOf(signIn: IAccessSignIn): GitHubAccessGrant | GitHubAccessRefusal {
    const current = signIn.current;
    const token = signIn.token;
    if (!Object.isNull(current.account) && !Object.isNull(token))
      return new GitHubAccessGrant(token, current.account.login, Resources.host);
    if (current.state === SignInState.Waiting)
      return new GitHubAccessRefusal(Resources.accessWaitingReason);
    return new GitHubAccessRefusal(signIn.keptUnreadable ? Resources.accessUnreadableReason : Resources.accessSignedOutReason);
  }
}
