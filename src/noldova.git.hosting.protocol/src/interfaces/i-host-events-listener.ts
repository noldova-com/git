/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostEventKey } from "../models/host-event-key.ts";

export interface IHostEventsListener {
  noticed(key: HostEventKey): void;
  covered(host: string, path: string): void;
}
