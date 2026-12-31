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
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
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

  public static toUnstage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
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

  // The files the paths name, each with its own bytes when its path isn't UTF-8. A `GitPath` names one file of the status, while a text names a file or a
  // folder, however it is spelled, and is refused when the status holds more than one that reads so.
  public static resolve(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    if (all)
      return status.entries.filter(belongs).map(t => StatusPaths.pathOf(t));
    const texts = new Map(status.entries.map(t => [t.path, StatusPaths.pathOf(t)]));
    const keys = new Set(status.entries.map(t => GitPath.keyOf(t.path, t.pathBytes)));
    const shared = StatusPaths.sharedNames(status);

    return paths.flatMap(path => {
      if (path instanceof GitPath) {
        if (!keys.has(GitPath.keyOf(path.text, path.bytes)))
          throw new StatusMovedException();
        return [path];
      }
      for (const name of new Set([path, StatusPaths.plainOf(path), StatusPaths.plainOf(path.replaceAll(Resources.backslash, Resources.posixSeparator))])) {
        if (shared.has(name))
          throw new NameSharedException(path);
        const known = texts.get(name);
        const found = Object.isUndefined(known) ? StatusPaths.under(status, name, belongs) : [known];
        if (found.length > 0)
          return found;
      }
      return [new GitPath(path, undefined)];
    });
  }

  // The texts that more than one file or folder of the status is shown as. Only a text with the character that stands for invalid bytes can be one.
  private static sharedNames(status: GitStatus): ReadonlySet<string> {
    const bytes = new Map<string, string>();
    const shared = new Set<string>();
    for (const entry of status.entries) {
      if (!entry.path.includes(Resources.replacementCharacter))
        continue;
      const raw = GitPath.toBytes(entry.path, entry.pathBytes).toString(Resources.latin1Encoding).split(Resources.posixSeparator);
      const names = entry.path.split(Resources.posixSeparator);
      for (let count = 1; count <= names.length; count++) {
        const name = names.slice(0, count).join(Resources.posixSeparator);
        const own = raw.slice(0, count).join(Resources.posixSeparator);
        if ((bytes.get(name) ?? own) !== own)
          shared.add(name);
        bytes.set(name, own);
      }
    }
    return shared;
  }

  // The path without the parts that lead nowhere, such as "./a//b/" for "a/b".
  private static plainOf(path: string): string {
    return path.split(Resources.posixSeparator).filter(t => t !== "" && t !== Resources.currentFolder).join(Resources.posixSeparator);
  }

  private static pathOf(entry: StatusEntry): GitPath {
    return new GitPath(entry.path, entry.pathBytes);
  }

  private static under(status: GitStatus, folder: string, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    const prefix: string = `${folder}${Resources.posixSeparator}`;

    return status.entries.filter(t => belongs(t) && t.path.startsWith(prefix)).map(t => StatusPaths.pathOf(t));
  }

  private static isChange(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Ignored;
  }
}
