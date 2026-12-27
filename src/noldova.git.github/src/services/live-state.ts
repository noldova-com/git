/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

export class LiveState {
  private readonly write: (line: string) => void;
  private line: string | null = null;

  public constructor(write: (line: string) => void) {
    this.write = write;
  }

  public get isSaid(): boolean {
    return !Object.isNull(this.line);
  }

  public say(line: string): void {
    if (line === this.line)
      return;
    this.line = line;
    this.write(line);
  }
}
