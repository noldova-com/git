/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { EventChannel } from "@noldova/desktop.runtime";
import { type HostEventKey, HostEventsState } from "@noldova/git.hosting.protocol";

import type { IRelayListener } from "../interfaces/i-relay-listener.ts";
import { Resources } from "../resources.ts";

export class RelayPublisher implements IRelayListener {
  private readonly notices: EventChannel;
  private readonly changes: EventChannel;
  private covered: readonly string[] = [];
  private connections: number = 0;

  public constructor(notices: EventChannel, changes: EventChannel) {
    this.notices = notices;
    this.changes = changes;
  }

  public get state(): HostEventsState {
    return new HostEventsState(Resources.host, this.covered, this.connections);
  }

  public noticed(key: HostEventKey): void {
    this.notices.publish(key.toJson());
  }

  public connected(): void {
    this.connections++;
    this.changes.publish(this.state.toJson());
  }

  public coverageChanged(covered: readonly string[]): void {
    this.covered = [...covered];
    this.changes.publish(this.state.toJson());
  }
}
