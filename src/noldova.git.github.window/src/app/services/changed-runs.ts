/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type Signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import type { HostActivityReference, HostCheck } from "@noldova/git.hosting.protocol";

import { RunDocument } from "../models/run-document.ts";
import { RunJobLink } from "../models/run-job-link.ts";

export class ChangedRuns {
  private static readonly changed: WeakMap<IWindowPartContext, WritableSignal<HostActivityReference | null>> = new WeakMap();

  public static lastIn(context: IWindowPartContext): Signal<HostActivityReference | null> {
    return ChangedRuns.lastOf(context).asReadonly();
  }

  public static add(context: IWindowPartContext, run: HostActivityReference): void {
    ChangedRuns.lastOf(context).set(run);
  }

  public static hasCheckIn(run: HostActivityReference, checks: readonly HostCheck[]): boolean {
    const instance: string = RunDocument.instanceOf(run);
    return checks.map(t => Object.isNull(t.url) ? null : RunJobLink.of(t.url)).some(t => !Object.isNull(t) && RunDocument.instanceOf(t.run) === instance);
  }

  private static lastOf(context: IWindowPartContext): WritableSignal<HostActivityReference | null> {
    const last: WritableSignal<HostActivityReference | null> = ChangedRuns.changed.get(context) ?? signal<HostActivityReference | null>(null, { equal: () => false });
    ChangedRuns.changed.set(context, last);
    return last;
  }
}
