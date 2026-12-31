/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const PullRequestMergeState = {
  Ready: "Ready",
  Blocked: "Blocked",
  NotKnown: "NotKnown"
} as const;

export type PullRequestMergeState = (typeof PullRequestMergeState)[keyof typeof PullRequestMergeState];
