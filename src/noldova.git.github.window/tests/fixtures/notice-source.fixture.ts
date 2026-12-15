/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostEventKey, IHostEvents, IHostEventsListener } from "@noldova/git.hosting.protocol";

export class NoticeSource implements IHostEvents {
  private readonly listeners: Map<string, Set<IHostEventsListener>> = new Map();

  public isCovering: boolean = false;

  public get watched(): readonly string[] {
    return [...this.listeners].flatMap(([path, listeners]) => [...listeners].map(() => path));
  }

  public covers(): boolean {
    return this.isCovering;
  }

  public watch(_host: string, path: string, listener: IHostEventsListener): void {
    this.listeners.set(path, new Set([...this.listeners.get(path) ?? [], listener]));
  }

  public unwatch(_host: string, path: string, listener: IHostEventsListener): void {
    this.listeners.get(path)?.delete(listener);
  }

  public notice(key: HostEventKey): void {
    for (const listener of [...this.listeners.get(key.path) ?? []])
      listener.noticed(key);
  }

  public cover(path: string): void {
    this.isCovering = true;
    for (const listener of [...this.listeners.get(path) ?? []])
      listener.covered("github.com", path);
  }
}
