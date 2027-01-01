/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface IFolderParams {
  readonly folder: string;
  /** The repository the caller read the file in, by its identity, which the folder must still be in. */
  readonly repository?: string | null;
}
