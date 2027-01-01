/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What a write compares once more right before it changes anything, besides which repository the folder is in.
export const WriteComparison = {
  // The whole status, as for a write that takes or replaces the changed files, or that acts on the upstream.
  Status: "Status",
  // The branch, its commit and the index, which are quick to read however many files there are, as for a write that takes or changes what is staged.
  Index: "Index",
  // The branch and its commit, as for a write neither a changed file nor what is staged matters to.
  Head: "Head",
  // Nothing else, as for a write that compares each of its files itself, so one that moved doesn't hold back the others.
  Repository: "Repository"
} as const;

export type WriteComparison = (typeof WriteComparison)[keyof typeof WriteComparison];
