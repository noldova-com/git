/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { StatusEntry } from "@noldova/git.protocol";

// The files a status lists, which is all a path's text is read against, and whether the list was cut.
export interface IListedFiles {
  readonly entries: readonly StatusEntry[];
  readonly truncated: boolean;
}
