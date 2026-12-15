/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IHostEventsListener } from "@noldova/git.hosting.protocol";

export class GitHostWatch {
  public readonly host: string;
  public readonly path: string;
  public readonly listener: IHostEventsListener;

  public constructor(host: string, path: string, listener: IHostEventsListener) {
    this.host = host;
    this.path = path;
    this.listener = listener;
  }

  public is(host: string, path: string, listener: IHostEventsListener): boolean {
    return this.host === host && this.path === path && this.listener === listener;
  }
}
