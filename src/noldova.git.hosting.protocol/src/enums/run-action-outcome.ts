/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const RunActionOutcome = {
  Accepted: "Accepted",
  Changed: "Changed",
  Refused: "Refused",
  Unanswered: "Unanswered"
} as const;

export type RunActionOutcome = (typeof RunActionOutcome)[keyof typeof RunActionOutcome];
