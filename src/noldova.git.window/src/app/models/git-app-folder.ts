/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitAppPlace } from "../enums/git-app-place.ts";

export class GitAppFolder {
  public readonly place: GitAppPlace;
  public readonly folder: string | null;

  public constructor(place: GitAppPlace, folder: string | null) {
    this.place = place;
    this.folder = folder;
  }
}
