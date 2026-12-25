/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DiffPlace } from "@noldova/code.editor.diff.angular";

import type { GitDiffTexts } from "./git-diff-texts.ts";

export class GitDiffPlace {
  public readonly texts: GitDiffTexts;
  public readonly place: DiffPlace;

  public constructor(texts: GitDiffTexts, place: DiffPlace) {
    this.texts = texts;
    this.place = place;
  }
}
