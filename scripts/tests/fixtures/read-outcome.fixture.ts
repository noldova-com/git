/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { MemorySummary } from "../../angular/memory-summary.ts";
import { SocketSummary } from "../../angular/socket-summary.ts";
import { WindowsSocketReader } from "../../angular/windows-socket.reader.ts";
import { SocketStateException } from "../../exceptions/socket-state.exception.ts";

export class ReadOutcome {
  private static readonly NOT_SOCKET_STATE: string = "not a SocketStateException";

  public static ofConnections(port: number): string {
    try {
      const reader: WindowsSocketReader = new WindowsSocketReader();

      return SocketSummary.format(reader.readConnections(), reader.readPortRange(), port).includes("dynamic ports from") ? "read" : "unread";
    }
    catch (error) {
      return ReadOutcome.failed(error);
    }
  }

  public static ofMemory(): string {
    try {
      const summary: string = MemorySummary.format(new WindowsSocketReader().readMemory());

      return [summary.startsWith("non-paged pool unread") ? "pool unread" : "pool read", /; node \d+ process/u.test(summary) ? "node read" : "node unread"].join(", ");
    }
    catch (error) {
      return ReadOutcome.failed(error);
    }
  }

  private static failed(error: unknown): string {
    return error instanceof SocketStateException ? error.message : ReadOutcome.NOT_SOCKET_STATE;
  }
}
