/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type IWindowPartContext, WindowException } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { HostAvatar, HostChanges, HostItem, type HostPerson, HostPullRequestFiles, HostWorkItem, PersonQuery, WorkItemQuery } from "@noldova/git.hosting.protocol";
import { DiffScope, DiffScopeKind, DiffTotals, GitDiffParams, GitNames } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";
import { AzureDevOpsReferenceAnswer } from "../models/azure-devops-reference-answer.ts";
import type { AzureDevOpsReferenceLink } from "../models/azure-devops-reference-link.ts";
import { AzureDevOpsLocalFolder } from "./azure-devops-local-folder.ts";

export class AzureDevOpsReferenceAnswers {
  private readonly context: IWindowPartContext;

  public constructor(context: IWindowPartContext) {
    this.context = context;
  }

  public async readAsync({ query }: AzureDevOpsReferenceLink): Promise<AzureDevOpsReferenceAnswer | null> {
    if (query instanceof WorkItemQuery) {
      const workItem = await this.context.requestAsync(AzureDevOpsNames.readWorkItemMethod, query.toJson());
      if (Object.isNull(workItem))
        return null;
      const read = HostWorkItem.fromJson(workItem);
      return new AzureDevOpsReferenceAnswer(read, await this.avatarOfAsync(read.organization, read.assignee));
    }
    const item = await this.context.requestAsync(AzureDevOpsNames.readReferenceMethod, query.toJson());
    if (Object.isNull(item))
      return null;
    const read = await this.countedLocallyAsync(HostItem.fromJson(item));
    return new AzureDevOpsReferenceAnswer(read, await this.avatarOfAsync(read.reference.owner, read.author));
  }

  public async avatarOfAsync(organization: string, person: HostPerson | null): Promise<string | null> {
    if (Object.isNull(person) || !Object.isNull(person.avatar) || Resources.isGroupLogin(person.login))
      return person?.avatar ?? null;
    return this.context.requestAsync(AzureDevOpsNames.readPersonAvatarMethod, new PersonQuery(Resources.azureHost, organization, person.login).toJson())
      .then(t => HostAvatar.fromJson(t).avatar, () => null);
  }

  private async countedLocallyAsync(item: HostItem): Promise<HostItem> {
    const { changes } = item;
    if (Object.isNull(changes))
      return item;
    const folder: string | null = await AzureDevOpsLocalFolder.readAsync(this.context, item.url);
    if (Object.isNull(folder))
      return item;
    let method: string = AzureDevOpsNames.readPullRequestChangesMethod;
    try {
      const files = HostPullRequestFiles.fromJson(await this.context.requestAsync(method, item.reference.toJson()));
      if (Object.isNull(files.commonCommit) || Object.isNull(files.sourceCommit))
        return item;
      method = GitNames.diffTotalsMethod;
      const totals = DiffTotals.fromJson(await this.context.requestAsync(method,
        new GitDiffParams(folder, new DiffScope(DiffScopeKind.Range, files.commonCommit, files.sourceCommit)).toJson()));
      return HostItem.fromJson({ ...item.toJson(),
        [Resources.changesField]: new HostChanges(totals.added, totals.removed, totals.files, changes.headBranch, changes.baseBranch, changes.headCommit).toJson() });
    }
    catch (error) {
      if (!(error instanceof WindowException))
        throw error;
      this.context.log(Resources.formatRequestFailed(method, String(error)));
      return item;
    }
  }
}
