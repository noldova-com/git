/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { homedir } from "node:os";
import path from "node:path";

import { Resources } from "../resources.ts";

export class HomeFolder {
  public readonly folder: string;
  public readonly protectedNames: ReadonlySet<string>;

  public constructor(folder: string, protectedNames: ReadonlySet<string>) {
    this.folder = path.resolve(folder);
    this.protectedNames = protectedNames;
  }

  public static ofSystem(): HomeFolder {
    return new HomeFolder(homedir(), Resources.homeProtectedFoldersOf(process.platform));
  }

  public isWithin(folder: string): boolean {
    const relative = path.relative(path.resolve(folder), this.folder);
    return !path.isAbsolute(relative) && relative.split(path.sep)[0] !== Resources.parentSegment;
  }

  public asksForAccess(folder: string): boolean {
    return this.protectedNames.size > 0 && this.isWithin(folder);
  }

  public isProtected(folder: string): boolean {
    return this.protectedNames.has(path.basename(folder)) && path.relative(this.folder, path.dirname(path.resolve(folder))).length === 0;
  }
}
