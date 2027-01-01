/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ActiveConflict } from "@noldova/code.editor.merge.angular";

import type { GitShownFailure } from "../services/git-shown-failure.ts";

export class GitConflictDetail {
  public readonly active: ActiveConflict | null;
  public readonly language: string | null;
  public readonly leftoverMarkers: readonly string[] | null;
  public readonly markerFailure: GitShownFailure | null;

  public constructor(active: ActiveConflict | null, language: string | null, leftoverMarkers: readonly string[] | null,
    markerFailure: GitShownFailure | null) {
    this.active = active;
    this.language = language;
    this.leftoverMarkers = leftoverMarkers;
    this.markerFailure = markerFailure;
  }
}
