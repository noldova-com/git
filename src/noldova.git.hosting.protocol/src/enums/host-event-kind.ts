/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const HostEventKind = {
  PullRequest: "PullRequest",
  Reviews: "Reviews",
  Checks: "Checks",
  Run: "Run",
  Issue: "Issue"
} as const;

export type HostEventKind = (typeof HostEventKind)[keyof typeof HostEventKind];
