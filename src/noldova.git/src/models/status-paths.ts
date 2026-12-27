/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, type GitStatus, type StatusEntry } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { GitPath } from "./git-path.ts";

export class StatusPaths {
  public static isChanged(this: void, entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && StatusPaths.isChange(entry.worktree);
  }

  public static isStaged(this: void, entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && StatusPaths.isChange(entry.index) && entry.index !== FileState.Untracked;
  }

  public static isDiscardable(this: void, entry: StatusEntry): boolean {
    return StatusPaths.isChanged(entry) && Object.isNull(entry.submodule);
  }

  public static toUnstage(status: GitStatus, paths: readonly string[], all: boolean): readonly GitPath[] {
    const selected = new Set(StatusPaths.resolve(status, paths, all, StatusPaths.isStaged));
    const result = [...selected].map(t => new GitPath(t, undefined));
    for (const entry of status.entries) {
      if (entry.index !== FileState.Renamed || Object.isNull(entry.originalPath) || !selected.has(entry.path))
        continue;
      if (!Object.isUndefined(entry.originalPathBytes) || !selected.has(entry.originalPath))
        result.push(new GitPath(entry.originalPath, entry.originalPathBytes));
    }
    return result;
  }

  public static resolve(status: GitStatus, paths: readonly string[], all: boolean, belongs: (entry: StatusEntry) => boolean): readonly string[] {
    if (all)
      return status.entries.filter(belongs).map(t => t.path);
    const listed: ReadonlySet<string> = new Set(status.entries.map(t => t.path));

    return paths.flatMap(path => listed.has(path) ? [path] : StatusPaths.under(status, path, belongs));
  }

  private static under(status: GitStatus, folder: string, belongs: (entry: StatusEntry) => boolean): readonly string[] {
    const prefix: string = `${folder.replaceAll(Resources.backslash, Resources.posixSeparator).replace(Resources.trailingSeparatorsPattern, "")}${Resources.posixSeparator}`;
    const found: readonly string[] = status.entries.filter(t => belongs(t) && t.path.startsWith(prefix)).map(t => t.path);

    return found.length === 0 ? [folder] : found;
  }

  private static isChange(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Ignored;
  }
}
