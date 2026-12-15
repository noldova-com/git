/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { IRelaySocket } from "../interfaces/i-relay-socket.ts";
import type { IRelaySocketHandler } from "../interfaces/i-relay-socket-handler.ts";
import { Resources } from "../resources.ts";

export class WebRelaySocket implements IRelaySocket {
  private readonly socket: WebSocket;

  public constructor(socket: WebSocket, handler: IRelaySocketHandler) {
    this.socket = socket;
    socket.addEventListener("open", () => handler.opened());
    socket.addEventListener("message", event => {
      if (Object.isString(event.data))
        handler.message(event.data);
    });
    socket.addEventListener("close", event => handler.closed(event.code));
  }

  public send(text: string): void {
    if (this.socket.readyState === WebSocket.OPEN)
      this.socket.send(text);
  }

  public close(): void {
    this.socket.close(Resources.relayCloseNormal);
  }
}
