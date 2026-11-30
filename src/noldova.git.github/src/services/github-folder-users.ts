/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { MethodFailureException, ServiceAccessException } from "@noldova/desktop.runtime";
import type { GitRemote, GitRepositories } from "@noldova/git.protocol";

import { RemoteUser } from "../models/remote-user.ts";
import { GitHubAccounts } from "./github-accounts.ts";

export class GitHubFolderUsers {
  private readonly repositories: () => GitRepositories;

  public constructor(repositories: () => GitRepositories) {
    this.repositories = repositories;
  }

  public async userOfAsync(folder: string, remote: string, host: string, path: string, signal: AbortSignal): Promise<RemoteUser | null> {
    let repositories: GitRepositories;
    try {
      repositories = this.repositories();
    }
    catch (error) {
      if (!(error instanceof ServiceAccessException))
        throw error;
      return null;
    }
    try {
      const found: GitRemote | null = await repositories.readRemoteAsync(folder, remote, signal);
      if (Object.isNull(found) || Object.isNull(found.host) || Object.isNull(found.path) || !GitHubAccounts.isSameKey(found.host, found.path, host, path))
        return null;
      return new RemoteUser(await repositories.readRemoteUserAsync(folder, remote, signal));
    }
    catch (error) {
      if (!(error instanceof MethodFailureException))
        throw error;
      return null;
    }
  }
}
