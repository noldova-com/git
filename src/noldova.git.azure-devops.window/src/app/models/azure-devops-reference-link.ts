/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type HostReference, WorkItemQuery } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class AzureDevOpsReferenceLink {
  public readonly query: WorkItemQuery | HostReference;
  public readonly key: string;
  public readonly itemKey: string;
  public readonly project: string | null;
  public readonly organization: string;
  public readonly hasAction: boolean;

  public constructor(query: WorkItemQuery | HostReference, key: string, project: string | null = null, hasAction: boolean = true,
    itemKey: string = key) {
    this.query = query;
    this.key = key;
    this.itemKey = itemKey;
    this.project = project;
    this.organization = query instanceof WorkItemQuery ? query.organization : query.owner;
    this.hasAction = hasAction;
  }

  public withoutAction(): AzureDevOpsReferenceLink {
    return new AzureDevOpsReferenceLink(this.query, `${this.key}${Resources.withoutActionKeySuffix}`, this.project, false, this.itemKey);
  }
}
