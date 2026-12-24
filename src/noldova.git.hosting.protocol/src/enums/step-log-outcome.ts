/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const StepLogOutcome = {
  Read: "Read",
  End: "End",
  Missing: "Missing",
  TooLarge: "TooLarge",
  Elsewhere: "Elsewhere"
} as const;

export type StepLogOutcome = (typeof StepLogOutcome)[keyof typeof StepLogOutcome];
