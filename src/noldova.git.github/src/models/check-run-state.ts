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

export class CheckRunState {
  public static of(run: JsonReader): CheckState {
    const status: string = run.readString(Resources.statusField).toLowerCase();
    if (status !== Resources.completedCheckStatus)
      return status === Resources.runningCheckStatus ? CheckState.Running : CheckState.Queued;
    const conclusion: string = run.readString(Resources.conclusionField).toLowerCase();
    return Resources.succeededConclusions.includes(conclusion) ? CheckState.Succeeded
      : Resources.neutralConclusions.includes(conclusion) ? CheckState.Neutral : CheckState.Failed;
  }
}
