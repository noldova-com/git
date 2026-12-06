/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import type { IGitFolderProvider } from "../interfaces/i-git-folder-provider.ts";

export class GitProvidedFolder implements IGitFolderProvider {
  public readonly context: IWindowPartContext;
  public readonly folder: Signal<string | null>;
  public readonly inFront: Signal<boolean> | undefined;

  public constructor(context: IWindowPartContext, folder: Signal<string | null>, inFront: Signal<boolean> | undefined) {
    this.context = context;
    this.folder = folder;
    this.inFront = inFront;
  }
}
