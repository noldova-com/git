/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { UndoHistory } from "@noldova/code.editor";
import type { DocumentDiff } from "@noldova/code.editor.diff";

export class GitDiffView {
  public readonly diff: DocumentDiff;
  public readonly history: UndoHistory;

  public constructor(diff: DocumentDiff, history: UndoHistory) {
    this.diff = diff;
    this.history = history;
  }
}
