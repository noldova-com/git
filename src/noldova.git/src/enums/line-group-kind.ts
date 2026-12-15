/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const LineGroupKind = {
  // One line of each side that says the same, though the space around it may differ.
  Pair: "Pair",
  // One line of each side that share more than half of their words, so one is the other reworked.
  Alike: "Alike",
  // Lines only one side has, or that stand for other lines of the other side.
  Change: "Change",
  // Lines the two sides can be matched by in more than one way.
  Unclear: "Unclear"
} as const;

export type LineGroupKind = (typeof LineGroupKind)[keyof typeof LineGroupKind];
