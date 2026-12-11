/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IRelaySocket } from "./i-relay-socket.ts";
import type { IRelaySocketHandler } from "./i-relay-socket-handler.ts";

export interface IRelaySockets {
  open(address: string, handler: IRelaySocketHandler): IRelaySocket;
}
