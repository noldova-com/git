/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { PullRequestMergeState } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class GraphMerge {
  // Whether GitHub lets the account the answer was read with merge the pull request as it stands.
  public static stateOf(repository: JsonReader, pull: JsonReader): PullRequestMergeState {
    const mergeable: string = pull.readString(Resources.graphMergeableField);
    const status: string = pull.readString(Resources.graphMergeStateField);
    if (!GraphMerge.isOpen(pull) || pull.readBoolean(Resources.graphDraftField) || pull.readBoolean(Resources.graphQueueField) || !GraphMerge.canWrite(repository)
      || mergeable === Resources.graphConflictingState)
      return PullRequestMergeState.Blocked;
    if (mergeable === Resources.graphUnknownState || status === Resources.graphUnknownState)
      return PullRequestMergeState.NotKnown;
    return mergeable === Resources.graphMergeableState && Resources.graphMergeableStates.includes(status) ? PullRequestMergeState.Ready : PullRequestMergeState.Blocked;
  }

  public static isOpen(pull: JsonReader): boolean {
    return pull.readString(Resources.stateField) === Resources.graphOpenState;
  }

  public static canWrite(repository: JsonReader): boolean {
    return !repository.readBoolean(Resources.graphArchivedField)
      && Resources.graphWritePermissions.includes(repository.readNullableString(Resources.graphPermissionField) ?? "");
  }
}
