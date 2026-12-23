/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IFolderWatches } from "../interfaces/i-folder-watches.ts";
import { MacFolderWatches } from "./mac-folder-watches.ts";
import { NodeFolderWatches } from "./node-folder-watches.ts";

export class FolderWatches {
  public static of(platform: string): IFolderWatches {
    return platform === "darwin" ? new MacFolderWatches() : new NodeFolderWatches();
  }
}
