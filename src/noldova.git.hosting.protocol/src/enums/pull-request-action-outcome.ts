/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const PullRequestActionOutcome = {
  Accepted: "Accepted",
  Changed: "Changed",
  RulesChanged: "RulesChanged",
  Refused: "Refused",
  Unanswered: "Unanswered"
} as const;

export type PullRequestActionOutcome = (typeof PullRequestActionOutcome)[keyof typeof PullRequestActionOutcome];
