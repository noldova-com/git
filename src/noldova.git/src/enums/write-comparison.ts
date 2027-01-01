/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What a write compares once more right before it changes anything, besides which repository the folder is in.
export enum WriteComparison {
  // The whole status, as for a write that takes or replaces the changed files, or that acts on the upstream.
  Status = "status",
  // The branch, its commit and the index, which are quick to read however many files there are, as for a write no changed file matters to.
  Head = "head",
  // Nothing else, as for a write that compares each of its files itself, so one that moved doesn't hold back the others.
  Repository = "repository"
}
