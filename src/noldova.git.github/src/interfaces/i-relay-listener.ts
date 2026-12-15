/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostEventKey } from "@noldova/git.hosting.protocol";

export interface IRelayListener {
  noticed(key: HostEventKey): void;
  connected(): void;
  limitReached(): void;
  coverageChanged(covered: readonly string[]): void;
}
