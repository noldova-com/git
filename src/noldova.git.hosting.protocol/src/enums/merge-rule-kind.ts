/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const MergeRuleKind = {
  FailedCheck: "FailedCheck",
  RunningCheck: "RunningCheck",
  MissingCheck: "MissingCheck",
  MissingReview: "MissingReview",
  ChangesRequested: "ChangesRequested",
  OpenThreads: "OpenThreads",
  Behind: "Behind",
  Other: "Other"
} as const;

export type MergeRuleKind = (typeof MergeRuleKind)[keyof typeof MergeRuleKind];
