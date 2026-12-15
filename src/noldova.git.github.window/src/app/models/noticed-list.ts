/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitNoticedRead } from "@noldova/git.window";

export class NoticedList {
  private readonly noticed: GitNoticedRead;
  private views: number = 0;

  public constructor(noticed: GitNoticedRead) {
    this.noticed = noticed;
  }

  public add(host: string, path: string): void {
    this.views++;
    if (this.views > 1)
      return;
    this.noticed.start();
    if (this.noticed.isCovered)
      this.noticed.covered(host, path);
  }

  public remove(): boolean {
    this.views--;
    if (this.views > 0)
      return false;
    this.stop();
    return true;
  }

  public stop(): void {
    this.noticed.stop();
  }
}
