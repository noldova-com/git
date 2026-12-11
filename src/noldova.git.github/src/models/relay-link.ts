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
import type { IRelayLinkOwner } from "../interfaces/i-relay-link-owner.ts";

export class RelayLink implements IRelaySocketHandler {
  private readonly owner: IRelayLinkOwner;
  private readonly socket: IRelaySocket;

  public constructor(owner: IRelayLinkOwner, sockets: IRelaySockets, address: string) {
    this.owner = owner;
    this.socket = sockets.open(address, this);
  }

  public opened(): void {
    this.owner.opened(this);
  }

  public message(text: string): void {
    this.owner.message(this, text);
  }

  public closed(code: number): void {
    this.owner.closed(this, code);
  }

  public send(text: string): void {
    this.socket.send(text);
  }

  public close(): void {
    this.socket.close();
  }
}
