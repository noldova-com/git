/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostEventKey, IHostEventsListener } from "@noldova/git.hosting.protocol";

export class QuietListener implements IHostEventsListener {
  public noticed(_key: HostEventKey): void {
  }

  public covered(_host: string, _path: string): void {
  }
}
