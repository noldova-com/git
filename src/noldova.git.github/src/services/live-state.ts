/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { EventsRefusal } from "../enums/events-refusal.ts";
import type { EventsRefusedException } from "../exceptions/events-refused.exception.ts";
import { Resources } from "../resources.ts";

export class LiveState {
  private readonly write: (line: string) => void;
  private readonly refused: Set<string> = new Set();
  private line: string | null = null;

  public constructor(write: (line: string) => void) {
    this.write = write;
  }

  public opened(address: string): void {
    this.refused.delete(address);
    if (this.refused.size === 0)
      this.say(Resources.liveOnLine);
  }

  public refuse(address: string, error: EventsRefusedException): void {
    if (error.refusal === EventsRefusal.SignedOut || error.refusal === EventsRefusal.Missing)
      return;
    this.refused.add(address);
    if (error.refusal === EventsRefusal.Full)
      this.say(Resources.liveFullLine);
    else
      this.say(Object.isNull(error.reason) ? Resources.liveUnansweredLine : Resources.formatLiveRefused(error.reason));
  }

  public leave(address: string): void {
    this.refused.delete(address);
  }

  private say(line: string): void {
    if (line === this.line)
      return;
    this.line = line;
    this.write(line);
  }
}
