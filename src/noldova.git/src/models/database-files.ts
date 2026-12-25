/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";

import { Resources } from "../resources.ts";

export class DatabaseFiles {
  public static readonly none: DatabaseFiles = new DatabaseFiles([]);
  private readonly identities: ReadonlySet<string>;

  public constructor(files: readonly BigIntStats[]) {
    this.identities = new Set(files.map(t => Resources.formatFileIdentity(t.dev, t.ino)));
  }

  public includes(file: BigIntStats): boolean {
    return this.identities.has(Resources.formatFileIdentity(file.dev, file.ino));
  }
}
