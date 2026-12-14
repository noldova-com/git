/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

// One line of a whole file's diff, with git's mark and its text, its break included, one character to a byte.
export class FileLine {
  public readonly mark: string;
  public readonly text: string;
  // What the line says, with no byte order mark and no space around it.
  public readonly words: string;
  public readonly isChosen: boolean;

  public constructor(mark: string, text: string, isChosen: boolean) {
    this.mark = mark;
    this.text = text;
    this.words = text.replaceAll(Resources.lineEdgePattern, "");
    this.isChosen = isChosen;
  }
}
