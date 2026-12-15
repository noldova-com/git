/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IRelaySocketHandler } from "../../src/interfaces/i-relay-socket-handler.ts";

export class HeardSocket implements IRelaySocketHandler {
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
