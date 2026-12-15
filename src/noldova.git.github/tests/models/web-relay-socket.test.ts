/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { WebRelaySocket } from "../../src/models/web-relay-socket.ts";
import { HeardSocket } from "../fixtures/heard-socket.fixture.ts";
import { RelayServerDouble } from "../fixtures/relay-server.fixture.ts";

describe("WebRelaySocket", () => {
  let server: RelayServerDouble = new RelayServerDouble();

  beforeEach(() => {
    server = new RelayServerDouble();
  });

  afterEach(async () => {
    await server.stopAsync();
  });

  it("sends nothing before the WebSocket opens or after it closes, passes text on but nothing binary, and closes normally", async () => {
    const handler: HeardSocket = new HeardSocket();
    const socket: WebRelaySocket = new WebRelaySocket(new WebSocket(await server.startAsync()), handler);

    socket.send("early");
    await handler.heardAsync(1);
    socket.send("now");
    await server.heardAsync(1);
    server.sendBinary();
    server.send("text");
    await handler.heardAsync(2);
    socket.close();
    await handler.heardAsync(3);
    socket.send("late");

    assert.deepEqual([server.received, handler.heard], [["now"], ["opened", "message text", "closed 1000"]]);
  });
});
