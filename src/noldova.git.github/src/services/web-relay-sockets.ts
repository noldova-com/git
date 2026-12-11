/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IRelaySocket } from "../interfaces/i-relay-socket.ts";
import type { IRelaySocketHandler } from "../interfaces/i-relay-socket-handler.ts";
import type { IRelaySockets } from "../interfaces/i-relay-sockets.ts";
import { WebRelaySocket } from "../models/web-relay-socket.ts";

export class WebRelaySockets implements IRelaySockets {
  private readonly create: typeof WebSocket;

  public constructor(create: typeof WebSocket = WebSocket) {
    this.create = create;
  }

  public open(address: string, handler: IRelaySocketHandler): IRelaySocket {
    return new WebRelaySocket(new this.create(address), handler);
  }
}
