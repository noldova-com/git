/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostEventKey, HostEventsState, HostingProtocolException, type IHostEvents, type IHostEventsListener, RepositoryQuery }
  from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class GitHubHostEvents implements IHostEvents {
  private readonly context: IWindowPartContext;
  private readonly listeners: Map<string, Set<IHostEventsListener>> = new Map<string, Set<IHostEventsListener>>();
  private readonly unfollow: readonly (() => void)[];
  private state: HostEventsState = new HostEventsState(Resources.eventsHost, [], 0);

  public constructor(context: IWindowPartContext) {
    this.context = context;
    this.unfollow = [
      context.onEvent(GitHubNames.eventsNoticedEvent,
        payload => this.read(GitHubNames.eventsNoticedEvent, () => this.noticed(HostEventKey.fromJson(payload)))),
      context.onEvent(GitHubNames.eventsChangedEvent,
        payload => this.read(GitHubNames.eventsChangedEvent, () => this.changed(HostEventsState.fromJson(payload))))
    ];
  }

  public covers(host: string, path: string): boolean {
    return host === Resources.eventsHost && this.state.covers(path);
  }

  public watch(host: string, path: string, listener: IHostEventsListener): void {
    if (host !== Resources.eventsHost)
      return;
    const listeners: Set<IHostEventsListener> | undefined = this.listeners.get(path);
    if (!Object.isUndefined(listeners)) {
      listeners.add(listener);
      return;
    }
    this.listeners.set(path, new Set<IHostEventsListener>([listener]));
    void this.sendAsync(GitHubNames.watchEventsMethod, path);
  }

  public unwatch(host: string, path: string, listener: IHostEventsListener): void {
    const listeners: Set<IHostEventsListener> | undefined = host === Resources.eventsHost ? this.listeners.get(path) : undefined;
    if (Object.isUndefined(listeners) || !listeners.delete(listener) || listeners.size > 0)
      return;
    this.listeners.delete(path);
    void this.sendAsync(GitHubNames.unwatchEventsMethod, path);
  }

  public stop(): void {
    for (const unfollow of this.unfollow)
      unfollow();
    this.listeners.clear();
  }

  private noticed(key: HostEventKey): void {
    if (key.host !== Resources.eventsHost)
      return;
    for (const listener of [...this.listeners.get(key.path) ?? []])
      listener.noticed(key);
  }

  private changed(state: HostEventsState): void {
    if (state.host !== Resources.eventsHost)
      return;
    const isReconnect: boolean = this.state.connections > 0 && state.connections > this.state.connections;
    this.state = state;
    if (!isReconnect)
      return;
    for (const listener of new Set<IHostEventsListener>([...this.listeners.values()].flatMap(t => [...t])))
      listener.reconnected(state.host);
  }

  private read(event: string, handle: () => void): void {
    try {
      handle();
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      this.context.log(Resources.formatEventUnread(event, String(error)));
    }
  }

  private async sendAsync(method: string, path: string): Promise<void> {
    try {
      await this.context.requestAsync(method, new RepositoryQuery(Resources.eventsHost, path).toJson());
    }
    catch (error) {
      this.context.log(Resources.formatRequestFailed(method, String(error)));
    }
  }
}
