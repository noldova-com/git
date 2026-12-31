/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";
import { CheckState } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class CommitStatusState {
  public static of(status: JsonReader): CheckState {
    const state: string = status.readString(Resources.stateField).toLowerCase();
    if (state === Resources.pendingCommitStatus)
      return CheckState.Running;
    return state === Resources.succeededCommitStatus ? CheckState.Succeeded : CheckState.Failed;
  }
}
