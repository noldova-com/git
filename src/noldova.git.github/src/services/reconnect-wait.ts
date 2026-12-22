/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class ReconnectWait {
  public static after(failures: number): number {
    const longest: number = Math.min(Resources.longestReconnectWait, Resources.shortestReconnectWait * 2 ** failures);
    return longest / 2 + Math.random() * longest / 2;
  }
}
