/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostingNames, HostRepositoryList, RepositoryListQuery, RepositorySearch } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import type { IProvidedGitHostAccount } from "../interfaces/i-provided-git-host-account.ts";

export class GitCloneSource {
  public readonly key: string;
  public readonly label: string;
  public readonly host: string;
  public readonly login: string;
  private readonly provided: IProvidedGitHostAccount;
  private readonly account: number;

  public constructor(provided: IProvidedGitHostAccount, account: number, login: string) {
    this.key = `${provided.account.id}${Resources.cloneSourceSeparator}${account}`;
    this.label = Resources.formatCloneSource(login, provided.account.column);
    this.host = provided.account.host;
    this.login = login;
    this.provided = provided;
    this.account = account;
  }

  public async readAsync(isFresh: boolean): Promise<HostRepositoryList> {
    return HostRepositoryList.fromJson(await this.provided.context.requestAsync(this.methodOf(HostingNames.readRepositoriesMethod),
      new RepositoryListQuery(this.account, isFresh).toJson()));
  }

  public async searchAsync(text: string): Promise<HostRepositoryList> {
    return HostRepositoryList.fromJson(await this.provided.context.requestAsync(this.methodOf(HostingNames.searchRepositoriesMethod),
      new RepositorySearch(this.account, text).toJson()));
  }

  private methodOf(name: string): string {
    const id: string = this.provided.account.id;
    return HostingNames.nameOf(id.slice(0, id.indexOf(Resources.hostIdSeparator)), name);
  }
}
