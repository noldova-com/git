/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";

// A list of which GitHub gave every row it counts, and the pages that took.
export class WholeList {
  public readonly rows: readonly JsonReader[];
  public readonly pages: number;

  public constructor(rows: readonly JsonReader[], pages: number) {
    this.rows = rows;
    this.pages = pages;
  }
}
