/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DiffScope } from "@noldova/git.protocol";

// A diff whose contents a partial clone left out, as git.loadDiff takes it.
export class GitMissingContent {
  public readonly folder: string;
  public readonly scope: DiffScope;
  public readonly path: string | null;
  public readonly originalPath: string | null;

  public constructor(folder: string, scope: DiffScope, path: string | null = null, originalPath: string | null = null) {
    this.folder = folder;
    this.scope = scope;
    this.path = path;
    this.originalPath = originalPath;
  }

  // Tells whether both are the same diff, so a view that reads it again keeps the load it shows.
  public equals(other: GitMissingContent): boolean {
    return this.folder === other.folder && this.path === other.path && this.originalPath === other.originalPath && this.scope.kind === other.scope.kind
      && this.scope.from === other.scope.from && this.scope.to === other.scope.to;
  }
}
