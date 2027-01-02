/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitShownFailure } from "../services/git-shown-failure.ts";

export class GitEmptyState {
  public readonly icon: string;
  public readonly heading: string;
  public readonly text: string;
  public readonly failure: GitShownFailure | null;

  public constructor(icon: string, heading: string, text: string, failure: GitShownFailure | null = null) {
    this.icon = icon;
    this.heading = heading;
    this.text = text;
    this.failure = failure;
  }
}
