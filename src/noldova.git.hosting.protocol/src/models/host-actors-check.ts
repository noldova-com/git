/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ActorsCheckState } from "../enums/actors-check-state.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostActorsCheck {
  public static readonly maximumActors: number = Resources.maximumActors;

  public readonly state: ActorsCheckState;
  public readonly writerIds: readonly string[];

  public constructor(state: ActorsCheckState, writerIds: readonly string[] = []) {
    if (writerIds.length > Resources.maximumActors || new Set(writerIds).size !== writerIds.length || writerIds.length > 0 && state !== ActorsCheckState.Checked)
      FieldCheck.fail(Resources.writerIdsField, Resources.writerIdsExpected);
    writerIds.forEach(t => FieldCheck.requireText(t, Resources.writerIdsField));

    this.state = state;
    this.writerIds = [...writerIds];
  }
}
