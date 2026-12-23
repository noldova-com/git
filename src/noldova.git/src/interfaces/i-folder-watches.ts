/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IFolderWatchListener } from "./i-folder-watch-listener.ts";

// Opens the folder watches the change monitor keeps, as each platform gives them.
export interface IFolderWatches {
  // Throws when the folder can't be watched, as a missing one; the answer closes the watch and never waits for the system.
  open(folder: string, isRecursive: boolean, listener: IFolderWatchListener): Disposable;
}
