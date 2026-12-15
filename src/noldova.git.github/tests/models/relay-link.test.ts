/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { IRelayLinkOwner } from "../../src/interfaces/i-relay-link-owner.ts";
import { RelayLink } from "../../src/models/relay-link.ts";
import { DoubleSockets } from "../fixtures/relay-doubles.fixture.ts";

class HeardOwner implements IRelayLinkOwner {
  public readonly links: RelayLink[] = [];
  public readonly heard: string[] = [];

  public opened(link: RelayLink): void {
    this.hear(link, "opened");
  }

  public message(link: RelayLink, text: string): void {
    this.hear(link, `message ${text}`);
  }

  public closed(link: RelayLink, code: number): void {
    this.hear(link, `closed ${code}`);
  }

  private hear(link: RelayLink, line: string): void {
    this.links.push(link);
    this.heard.push(line);
  }
}

describe("RelayLink", () => {
  it("opens a socket to the address, tells its owner what that socket hears naming itself, and sends and closes on it", () => {
    const owner: HeardOwner = new HeardOwner();
    const sockets: DoubleSockets = new DoubleSockets();
    const first: RelayLink = new RelayLink(owner, sockets, "wss://events.example.com/live");
    const firstSocket = sockets.last;
    const second: RelayLink = new RelayLink(owner, sockets, "wss://events.example.com/live");

    firstSocket.handler.opened();
    sockets.last.handler.message("{}");
    firstSocket.handler.closed(4003);
    first.send('{"subscribe":{}}');
    second.close();

    assert.equal(firstSocket.address, "wss://events.example.com/live");
    assert.deepEqual(owner.heard, ["opened", "message {}", "closed 4003"]);
    assert.deepEqual(owner.links.map(t => t === first), [true, false, true]);
    assert.deepEqual([firstSocket.sent, firstSocket.isClosed, sockets.last.sent, sockets.last.isClosed], [[{ subscribe: {} }], false, [], true]);
  });
});
