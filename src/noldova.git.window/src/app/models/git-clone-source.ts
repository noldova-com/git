/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { AccountQuery, HostingNames, HostRepositoryList } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import type { IProvidedGitHostAccount } from "../interfaces/i-provided-git-host-account.ts";

export class GitCloneSource {
  public readonly key: string;
  public readonly label: string;
  public readonly host: string;
  private readonly provided: IProvidedGitHostAccount;
  private readonly account: number;

  public constructor(provided: IProvidedGitHostAccount, account: number, login: string) {
    this.key = `${provided.account.id}${Resources.cloneSourceSeparator}${account}`;
    this.label = Resources.formatCloneSource(login, provided.account.column);
    this.host = provided.account.host;
    this.provided = provided;
    this.account = account;
  }

  public async readAsync(): Promise<HostRepositoryList> {
    const id: string = this.provided.account.id;
    const method: string = HostingNames.nameOf(id.slice(0, id.indexOf(Resources.hostIdSeparator)), HostingNames.readRepositoriesMethod);
    return HostRepositoryList.fromJson(await this.provided.context.requestAsync(method, new AccountQuery(this.account).toJson()));
  }
}
