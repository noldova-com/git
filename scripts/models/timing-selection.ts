/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import { RepositoryModule } from "./repository-module.ts";

export class TimingSelection {
  public static readonly all: TimingSelection = new TimingSelection(true, RepositoryModule.all);
  public static readonly root: TimingSelection = new TimingSelection(true, []);
  public static readonly windows: TimingSelection = new TimingSelection(false, RepositoryModule.all);

  public readonly runsRoot: boolean;
  public readonly windows: readonly RepositoryModule[];

  private constructor(runsRoot: boolean, windows: readonly RepositoryModule[]) {
    this.runsRoot = runsRoot;
    this.windows = windows;
  }

  public static from(args: readonly string[], environment: NodeJS.ProcessEnv): TimingSelection {
    if (args.includes(Resources.timingRootOption))
      return TimingSelection.root;
    if (environment[Resources.actionsVariable] === Resources.enabledValue && environment[Resources.hostedVariable] === Resources.enabledValue)
      return TimingSelection.windows;
    return TimingSelection.all;
  }

  public includes(file: string): boolean {
    const module = RepositoryModule.all.find(t => file.startsWith(`${t.windowFolder}${Resources.pathSeparator}`));
    return Object.isUndefined(module) ? this.runsRoot : this.windows.includes(module);
  }
}
