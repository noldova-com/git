/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitFormatKind } from "../enums/git-format-kind.ts";

// What a discard is asked for: its paths, null for every change, and what the dialog names, the path or every change with how many of its files are new.
export interface IGitDiscardAsk {
  readonly paths: readonly string[] | null;
  readonly path: string;
  // A path among them that isn't UTF-8, or reads like one that isn't, so its text doesn't name one file, or null when every path does.
  readonly inexact: string | null;
  readonly untracked: boolean;
  readonly files: number | null;
  readonly newFiles: number;
  // What changed in the files when no line's text did in any of them, otherwise empty.
  readonly formats: readonly GitFormatKind[];
}
