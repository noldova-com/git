/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { HostItem, HostWorkItem, ReferenceState } from "@noldova/git.hosting.protocol";

export class AzureDevOpsReferenceAnswer {
  public readonly item: HostWorkItem | HostItem;
  public readonly avatar: string | null;

  public constructor(item: HostWorkItem | HostItem, avatar: string | null) {
    this.item = item;
    this.avatar = avatar;
  }

  public get canChange(): boolean {
    return this.item instanceof HostWorkItem || this.item.state !== ReferenceState.Merged;
  }

  public with(item: HostWorkItem | HostItem, avatar: string | null = this.avatar): AzureDevOpsReferenceAnswer {
    return new AzureDevOpsReferenceAnswer(item, avatar);
  }

  public hasSameCommit(item: HostItem): boolean {
    return this.item instanceof HostItem && this.item.changes?.headCommit === item.changes?.headCommit;
  }

  public hasSameAssignee(item: HostWorkItem): boolean {
    return this.item instanceof HostWorkItem && this.item.assignee?.login === item.assignee?.login;
  }

  public equals(other: AzureDevOpsReferenceAnswer): boolean {
    return this.avatar === other.avatar && JSON.stringify(this.item.toJson()) === JSON.stringify(other.item.toJson());
  }
}
