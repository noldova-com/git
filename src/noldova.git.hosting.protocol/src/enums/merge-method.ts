/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const MergeMethod = {
  Merge: "Merge",
  Squash: "Squash",
  Rebase: "Rebase"
} as const;

export type MergeMethod = (typeof MergeMethod)[keyof typeof MergeMethod];
