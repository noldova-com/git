/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IWindowPartContext } from "@noldova/desktop.window";
import type { IHostEvents } from "@noldova/git.hosting.protocol";

export class GitProvidedHostEvents {
  public readonly context: IWindowPartContext;
  public readonly events: IHostEvents;

  public constructor(context: IWindowPartContext, events: IHostEvents) {
    this.context = context;
    this.events = events;
  }
}
