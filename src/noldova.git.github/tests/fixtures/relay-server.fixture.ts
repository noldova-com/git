/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import "@noldova/context.core";

export class RelayServerDouble {
  private static readonly GUID: string = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

  private readonly server: Server = createServer();
  private readonly sockets: Duplex[] = [];
  private readonly waiters: (() => void)[] = [];

  public readonly received: string[] = [];
  public closes: number = 0;

  public async startAsync(): Promise<string> {
    this.server.on("upgrade", (request: IncomingMessage, socket: Duplex) => this.accept(request, socket));
    await new Promise<void>(resolve => this.server.listen(0, "127.0.0.1", resolve));
    const address: AddressInfo | string | null = this.server.address();
    if (Object.isNull(address) || Object.isString(address))
      throw new RangeError("The double has no port.");
    return `ws://127.0.0.1:${address.port}/live`;
  }

  public async stopAsync(): Promise<void> {
    for (const socket of this.sockets)
      socket.destroy();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }

  public send(text: string): void {
    this.last().write(RelayServerDouble.frame(0x81, Buffer.from(text, "utf8")));
  }

  public sendBinary(): void {
    this.last().write(RelayServerDouble.frame(0x82, Buffer.from([1, 2, 3])));
  }

  public close(code: number): void {
    this.last().write(RelayServerDouble.frame(0x88, Buffer.from([code >> 8, code & 0xff])));
  }

  public async heardAsync(count: number): Promise<void> {
    while (this.received.length + this.closes < count)
      await new Promise<void>(resolve => this.waiters.push(resolve));
  }

  private accept(request: IncomingMessage, socket: Duplex): void {
    const accept: string = createHash("sha1").update(`${String(request.headers["sec-websocket-key"])}${RelayServerDouble.GUID}`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    this.sockets.push(socket);
    socket.on("data", (data: Buffer) => this.read(socket, data));
    socket.on("error", () => undefined);
  }

  private read(socket: Duplex, data: Buffer): void {
    let offset: number = 0;
    while (offset + 6 <= data.length) {
      const opcode: number = (data[offset] ?? 0) & 0x0f;
      const length: number = (data[offset + 1] ?? 0) & 0x7f;
      const mask: Buffer = data.subarray(offset + 2, offset + 6);
      const payload: Buffer = Buffer.from(data.subarray(offset + 6, offset + 6 + length).map((t, i) => t ^ (mask[i % 4] ?? 0)));
      offset += 6 + length;
      if (opcode === 0x1)
        this.received.push(payload.toString("utf8"));
      else if (opcode === 0x8) {
        this.closes++;
        socket.end(RelayServerDouble.frame(0x88, payload));
      }
    }
    for (const waiter of this.waiters.splice(0))
      waiter();
  }

  private last(): Duplex {
    const socket: Duplex | undefined = this.sockets.at(-1);
    if (Object.isUndefined(socket))
      throw new RangeError("No socket connected.");
    return socket;
  }

  private static frame(first: number, payload: Buffer): Buffer {
    return Buffer.concat([Buffer.from([first, payload.length]), payload]);
  }
}
