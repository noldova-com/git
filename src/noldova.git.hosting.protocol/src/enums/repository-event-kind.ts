/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const RepositoryEventKind = {
  PullRequestOpened: "PullRequestOpened",
  IssueOpened: "IssueOpened",
  Commented: "Commented",
  ChecksPassed: "ChecksPassed",
  ChecksFailed: "ChecksFailed"
} as const;

export type RepositoryEventKind = (typeof RepositoryEventKind)[keyof typeof RepositoryEventKind];
