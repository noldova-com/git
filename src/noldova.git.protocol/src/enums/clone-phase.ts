/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const ClonePhase = {
  Receiving: "Receiving",
  Resolving: "Resolving",
  CheckingOut: "CheckingOut"
} as const;

export type ClonePhase = (typeof ClonePhase)[keyof typeof ClonePhase];
