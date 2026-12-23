/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type IMacFolderWatchListener, MacFolderWatch } from "@noldova/desktop.runtime";

import type { IFolderWatches } from "../interfaces/i-folder-watches.ts";
import type { IFolderWatchListener } from "../interfaces/i-folder-watch-listener.ts";
import { Resources } from "../resources.ts";

// Noldova Desktop's own watches for macOS, whose closing waits for nothing.
export class MacFolderWatches implements IFolderWatches {
  private readonly openWatch: (folder: string, isRecursive: boolean, listener: IMacFolderWatchListener) => Disposable;

  public constructor(openWatch: (folder: string, isRecursive: boolean, listener: IMacFolderWatchListener) => Disposable = MacFolderWatch.open) {
    this.openWatch = openWatch;
  }

  public open(folder: string, isRecursive: boolean, listener: IFolderWatchListener): Disposable {
    return this.openWatch(folder, isRecursive, {
      onStarted: () => listener.onStarted(),
      onChanged: names => {
        for (const name of names)
          listener.onChanged(name);
      },
      onFailed: () => listener.onFailed(Resources.watchNotStarted)
    });
  }
}
