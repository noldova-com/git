/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import type { IRelaySocket } from "../../src/interfaces/i-relay-socket.ts";
import type { IRelaySocketHandler } from "../../src/interfaces/i-relay-socket-handler.ts";
import { WebRelaySockets } from "../../src/services/web-relay-sockets.ts";
import { RelayServerDouble } from "../fixtures/relay-server.fixture.ts";

class HeardSocket implements IRelaySocketHandler {
  public readonly heard: string[] = [];
  private readonly waiters: (() => void)[] = [];

  public opened(): void {
    this.hear("opened");
  }

  public message(text: string): void {
    this.hear(`message ${text}`);
  }

  public closed(code: number): void {
    this.hear(`closed ${code}`);
  }

  public async heardAsync(count: number): Promise<void> {
    while (this.heard.length < count)
      await new Promise<void>(resolve => this.waiters.push(resolve));
  }

  private hear(line: string): void {
    this.heard.push(line);
    for (const waiter of this.waiters.splice(0))
      waiter();
  }
}

describe("WebRelaySockets", () => {
  let server: RelayServerDouble = new RelayServerDouble();

  beforeEach(() => {
    server = new RelayServerDouble();
  });

  afterEach(async () => {
    await server.stopAsync();
  });

  it("opens a WebSocket to the relay, sends text once open, hears text but not binary messages, and hears the relay's close code", async () => {
    const address: string = await server.startAsync();
    const handler: HeardSocket = new HeardSocket();

    const socket: IRelaySocket = new WebRelaySockets().open(address, handler);
    socket.send("dropped before the socket opens");
    await handler.heardAsync(1);
    socket.send('{"authenticate":{}}');
    await server.heardAsync(1);
    server.sendBinary();
    server.send('{"authenticated":{}}');
    await handler.heardAsync(2);
    server.close(4001);
    await handler.heardAsync(3);

    assert.deepEqual(server.received, ['{"authenticate":{}}']);
    assert.deepEqual(handler.heard, ["opened", 'message {"authenticated":{}}', "closed 4001"]);
  });

  it("closes normally when asked", async () => {
    const address: string = await server.startAsync();
    const handler: HeardSocket = new HeardSocket();
    const socket: IRelaySocket = new WebRelaySockets().open(address, handler);
    await handler.heardAsync(1);

    socket.close();
    await handler.heardAsync(2);

    assert.deepEqual([handler.heard, server.closes], [["opened", "closed 1000"], 1]);
  });
});
