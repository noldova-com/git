/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const PullRequestReadFailure = {
  SignedOut: "SignedOut",
  OtherHost: "OtherHost",
  NotFound: "NotFound",
  RateLimited: "RateLimited",
  Unavailable: "Unavailable"
} as const;

export type PullRequestReadFailure = (typeof PullRequestReadFailure)[keyof typeof PullRequestReadFailure];
