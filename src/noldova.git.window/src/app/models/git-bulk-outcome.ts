/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitShownFailure } from "../services/git-shown-failure.ts";

export class GitBulkOutcome {
  public readonly repository: string;
  public readonly reason: GitShownFailure;

  public constructor(repository: string, reason: GitShownFailure) {
    this.repository = repository;
    this.reason = reason;
  }
}
