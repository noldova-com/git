/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { watch } from "node:fs";

import type { IFolderWatches } from "../interfaces/i-folder-watches.ts";
import type { IFolderWatchListener } from "../interfaces/i-folder-watch-listener.ts";

// Node's own watches, for Windows and Linux. On macOS, closing one can hold the whole process while the system's file service is slow.
export class NodeFolderWatches implements IFolderWatches {
  public open(folder: string, isRecursive: boolean, listener: IFolderWatchListener): Disposable {
    const watcher = watch(folder, isRecursive ? { persistent: false, recursive: true } : { persistent: false }, (_event, name) => listener.onChanged(name));
    watcher.on("error", (error: Error) => listener.onFailed(String(error)));
    listener.onStarted();
    return { [Symbol.dispose]: () => watcher.close() };
  }
}
