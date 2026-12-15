/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import type { IHostEvents, IHostEventsListener } from "@noldova/git.hosting.protocol";

import { GitHostWatch } from "../models/git-host-watch.ts";
import { GitProvidedHostEvents } from "../models/git-provided-host-events.ts";
import { Resources } from "../../resources.ts";

export class GitHostEvents implements IHostEvents {
  public static readonly shared: GitHostEvents = new GitHostEvents();

  private provided: readonly GitProvidedHostEvents[] = [];
  private watches: readonly GitHostWatch[] = [];

  private constructor() {
  }

  public static provide(context: IWindowPartContext, events: IHostEvents): () => void {
    return GitHostEvents.shared.add(new GitProvidedHostEvents(context, events));
  }

  public covers(host: string, path: string): boolean {
    return this.provided.some(t => this.tryOn(t, () => t.events.covers(host, path), false));
  }

  public watch(host: string, path: string, listener: IHostEventsListener): void {
    if (this.watches.some(t => t.is(host, path, listener)))
      return;
    const watch: GitHostWatch = new GitHostWatch(host, path, listener);
    this.watches = [...this.watches, watch];
    for (const provided of this.provided)
      this.start(provided, watch);
  }

  public unwatch(host: string, path: string, listener: IHostEventsListener): void {
    const watch: GitHostWatch | undefined = this.watches.find(t => t.is(host, path, listener));
    if (Object.isUndefined(watch))
      return;
    this.watches = this.watches.filter(t => t !== watch);
    for (const provided of this.provided)
      this.stop(provided, watch);
  }

  private add(provided: GitProvidedHostEvents): () => void {
    this.provided = [...this.provided, provided];
    for (const watch of this.watches)
      this.start(provided, watch);
    return () => {
      if (!this.provided.includes(provided))
        return;
      this.provided = this.provided.filter(t => t !== provided);
      for (const watch of this.watches)
        this.stop(provided, watch);
    };
  }

  private start(provided: GitProvidedHostEvents, watch: GitHostWatch): void {
    this.tryOn(provided, () => provided.events.watch(watch.host, watch.path, watch.listener), undefined);
  }

  private stop(provided: GitProvidedHostEvents, watch: GitHostWatch): void {
    this.tryOn(provided, () => provided.events.unwatch(watch.host, watch.path, watch.listener), undefined);
  }

  private tryOn<T>(provided: GitProvidedHostEvents, call: () => T, fallback: T): T {
    try {
      return call();
    }
    catch (error) {
      provided.context.log(Resources.formatHostEventsFailed(String(error)));
      return fallback;
    }
  }
}
