/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitSeenRepository } from "@noldova/git.protocol";

import type { IFolderParams } from "./i-folder-params.ts";

export interface IWriteParams extends IFolderParams {
  readonly basedOn: string;
  /** What the person saw of the repository, which the write compares in place of the whole status. */
  readonly seen?: GitSeenRepository | null;
}
