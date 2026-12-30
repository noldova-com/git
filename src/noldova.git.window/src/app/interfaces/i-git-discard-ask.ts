/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What a discard is asked for: its paths, null for every change, and what the dialog names, the path or every change with how many of its files are new.
export interface IGitDiscardAsk {
  readonly paths: readonly string[] | null;
  readonly path: string;
  readonly untracked: boolean;
  readonly files: number | null;
  readonly newFiles: number;
  // Whether the files' line ends are all that changed in them.
  readonly lineEnds: boolean;
}
