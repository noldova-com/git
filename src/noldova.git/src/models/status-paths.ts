/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, type GitStatus, type StatusEntry } from "@noldova/git.protocol";

import { NameSharedException } from "../exceptions/name-shared.exception.ts";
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

  // The path a staged rename moved the file from, or null for any other change and for a path that isn't UTF-8, which its text doesn't name.
  public static originalOf(status: GitStatus, path: string): string | null {
    return status.entries.find(t => t.path === path && t.index === FileState.Renamed && Object.isUndefined(t.originalPathBytes))?.originalPath ?? null;
  }

  public static toUnstage(status: GitStatus, paths: readonly string[], all: boolean): readonly GitPath[] {
    const selected = new Map(StatusPaths.resolve(status, paths, all, StatusPaths.isStaged).map(t => [GitPath.keyOf(t.text, t.bytes), t]));
    const result = [...selected.values()];
    for (const entry of status.entries) {
      if (entry.index !== FileState.Renamed || Object.isNull(entry.originalPath) || !selected.has(GitPath.keyOf(entry.path, entry.pathBytes)))
        continue;
      if (!selected.has(GitPath.keyOf(entry.originalPath, entry.originalPathBytes)))
        result.push(new GitPath(entry.originalPath, entry.originalPathBytes));
    }
    return result;
  }

  // The files the paths name, each with its own bytes when its path isn't UTF-8. A path's text that two files of the status share names neither.
  public static resolve(status: GitStatus, paths: readonly string[], all: boolean, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    if (all)
      return status.entries.filter(belongs).map(t => StatusPaths.pathOf(t));
    const listed = new Map<string, GitPath>();
    const shared = new Set<string>();
    for (const entry of status.entries) {
      const known = listed.get(entry.path);
      if (Object.isUndefined(known))
        listed.set(entry.path, StatusPaths.pathOf(entry));
      else if (known.bytes !== entry.pathBytes)
        shared.add(entry.path);
    }

    return paths.flatMap(path => {
      if (shared.has(path))
        throw new NameSharedException(path);
      const known = listed.get(path);
      return Object.isUndefined(known) ? StatusPaths.under(status, path, belongs) : [known];
    });
  }

  private static pathOf(entry: StatusEntry): GitPath {
    return new GitPath(entry.path, entry.pathBytes);
  }

  private static under(status: GitStatus, folder: string, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    const prefix: string = `${folder.replaceAll(Resources.backslash, Resources.posixSeparator).replace(Resources.trailingSeparatorsPattern, "")}${Resources.posixSeparator}`;
    const found: readonly GitPath[] = status.entries.filter(t => belongs(t) && t.path.startsWith(prefix)).map(t => StatusPaths.pathOf(t));

    return found.length === 0 ? [new GitPath(folder, undefined)] : found;
  }

  private static isChange(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Ignored;
  }
}
