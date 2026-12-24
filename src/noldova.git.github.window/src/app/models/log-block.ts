/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { LogLine } from "./log-line.ts";

export class LogBlock {
  public readonly key: string;
  public readonly lines: readonly LogLine[];

  public constructor(key: string, lines: readonly LogLine[]) {
    this.key = key;
    this.lines = lines;
  }
}
