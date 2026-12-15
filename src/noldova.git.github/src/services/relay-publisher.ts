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
import type { GitHubReads } from "./github-reads.ts";

export class RelayPublisher implements IRelayListener {
  private readonly notices: EventChannel;
  private readonly changes: EventChannel;
  private readonly reads: GitHubReads;
  private covered: readonly string[] = [];
  private isOverLimit: boolean = false;

  public constructor(notices: EventChannel, changes: EventChannel, reads: GitHubReads) {
    this.notices = notices;
    this.changes = changes;
    this.reads = reads;
  }

  public get state(): HostEventsState {
    return new HostEventsState(Resources.host, this.covered, this.isOverLimit);
  }

  public noticed(key: HostEventKey): void {
    this.reads.noticed(key);
    this.notices.publish(key.toJson());
  }

  public connected(): void {
    this.endLimit();
  }

  public limitReached(): void {
    if (this.isOverLimit)
      return;
    this.isOverLimit = true;
    this.changes.publish(this.state.toJson());
  }

  public signedOut(): void {
    this.endLimit();
  }

  public coverageChanged(covered: readonly string[]): void {
    for (const path of covered.filter(t => !this.covered.includes(t)))
      this.reads.covered(Resources.host, path);
    this.covered = [...covered];
    this.changes.publish(this.state.toJson());
  }

  private endLimit(): void {
    if (!this.isOverLimit)
      return;
    this.isOverLimit = false;
    this.changes.publish(this.state.toJson());
  }
}
