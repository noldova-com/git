/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { HostChanges, HostItem, HostPerson, type HostReference, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class GraphItem {
  public static of(reference: HostReference, item: JsonReader): HostItem {
    const isIssue: boolean = item.readString(Resources.graphTypeField) === Resources.graphIssueType;
    return isIssue ? GraphItem.issueOf(reference, item) : GraphItem.pullRequestOf(reference, item);
  }

  public static pullRequestOf(reference: HostReference, pull: JsonReader): HostItem {
    const changes: HostChanges = new HostChanges(pull.readInteger(Resources.additionsField), pull.readInteger(Resources.deletionsField),
      pull.readInteger(Resources.graphChangedFilesField), pull.readString(Resources.graphHeadBranchField), pull.readString(Resources.graphBaseBranchField),
      pull.readString(Resources.graphHeadCommitField));
    const closedAt: string | null = pull.readNullableString(Resources.graphMergedAtField) ?? pull.readNullableString(Resources.graphClosedAtField);
    return GraphItem.itemOf(reference, ReferenceKind.PullRequest, GraphItem.stateOf(pull), pull, closedAt, changes);
  }

  private static issueOf(reference: HostReference, issue: JsonReader): HostItem {
    const isOpen: boolean = issue.readString(Resources.graphIssueStateField) === Resources.graphOpenState;
    const notPlanned: boolean = issue.readNullableString(Resources.graphStateReasonField) === Resources.graphNotPlannedReason;
    const state: ReferenceState = isOpen ? ReferenceState.Open : notPlanned ? ReferenceState.ClosedNotPlanned : ReferenceState.ClosedDone;
    return GraphItem.itemOf(reference, ReferenceKind.Issue, state, issue, issue.readNullableString(Resources.graphClosedAtField), null);
  }

  private static itemOf(reference: HostReference, kind: ReferenceKind, state: ReferenceState, item: JsonReader, closedAt: string | null,
    changes: HostChanges | null): HostItem {
    return new HostItem(reference, kind, state, item.readString(Resources.titleField), item.readString(Resources.graphUrlField),
      GraphItem.authorOf(item.readNullableObject(Resources.authorField)), Date.parse(item.readString(Resources.graphCreatedAtField)),
      Object.isNull(closedAt) ? null : Date.parse(closedAt), item.readObject(Resources.commentsField).readInteger(Resources.graphTotalCountField), changes);
  }

  private static stateOf(pull: JsonReader): ReferenceState {
    const state: string = pull.readString(Resources.stateField);
    if (state !== Resources.graphOpenState)
      return state === Resources.graphMergedState ? ReferenceState.Merged : ReferenceState.Closed;
    return pull.readBoolean(Resources.graphDraftField) ? ReferenceState.Draft : ReferenceState.Open;
  }

  private static authorOf(author: JsonReader | null): HostPerson | null {
    if (Object.isNull(author))
      return null;
    const login: string = author.readNonBlankString(Resources.loginField);
    return new HostPerson(author.readString(Resources.graphTypeField) === Resources.graphBotType ? Resources.formatBotLogin(login) : login, null,
      author.readString(Resources.graphUrlField));
  }
}
