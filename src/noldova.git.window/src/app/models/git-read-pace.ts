/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";

export class GitReadPace {
  public static readonly item: GitReadPace = new GitReadPace(Resources.noticedItemReads, Resources.noticedItemReadsInterval);
  public static readonly list: GitReadPace = new GitReadPace(Resources.noticedListReads, Resources.noticedListReadsInterval);

  public readonly reads: number;
  public readonly milliseconds: number;

  public constructor(reads: number, milliseconds: number) {
    this.reads = reads;
    this.milliseconds = milliseconds;
  }
}
