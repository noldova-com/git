/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IWindowPartContext } from "@noldova/desktop.window";

import { Resources } from "../../resources.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";

// Tells the runtime whether the window shows, so it checks no repository for a window nobody sees.
export class GitWindowVisibility {
  public static follow(context: IWindowPartContext): () => void {
    const client: GitRuntimeClient = new GitRuntimeClient(context);
    const tell = (): void => void client.setVisibleAsync(!document.hidden).catch((error: unknown) => context.log(Resources.formatVisibilityFailed(String(error))));
    document.addEventListener(Resources.visibilityChangeEvent, tell);
    tell();
    return () => document.removeEventListener(Resources.visibilityChangeEvent, tell);
  }
}
