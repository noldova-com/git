/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const PullRequestAction = {
  Approve: "Approve",
  RequestChanges: "RequestChanges",
  Merge: "Merge",
  Close: "Close"
} as const;

export type PullRequestAction = (typeof PullRequestAction)[keyof typeof PullRequestAction];
