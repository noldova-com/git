/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const PullRequestBlock = {
  NotOpen: "NotOpen",
  NoRight: "NoRight",
  Own: "Own",
  Draft: "Draft",
  Conflict: "Conflict",
  Queue: "Queue",
  NotKnown: "NotKnown"
} as const;

export type PullRequestBlock = (typeof PullRequestBlock)[keyof typeof PullRequestBlock];
