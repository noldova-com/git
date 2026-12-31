/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, type GitStatus, type StatusEntry } from "@noldova/git.protocol";

import { ChangeMissingException } from "../exceptions/change-missing.exception.ts";
import { FolderTakenException } from "../exceptions/folder-taken.exception.ts";
import { NameSharedException } from "../exceptions/name-shared.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { Resources } from "../resources.ts";
import { GitPath } from "./git-path.ts";

export class StatusPaths {
  // The kinds of a staged change whose path HEAD doesn't have.
  private static readonly ADDED: readonly FileState[] = [FileState.Added, FileState.Renamed, FileState.Copied];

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

  // The changed files of the worktree the paths name, refused when a file or a folder among them needs the place of one that isn't.
  public static toStage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
    const chosen = StatusPaths.resolve(status, paths, all || StatusPaths.nameAll(paths), StatusPaths.isChanged);

    return StatusPaths.alone(status, chosen, StatusPaths.isChanged, StatusPaths.isDeleted);
  }

  // The staged files the paths name, each rename with the file it came from, refused as `toStage` does.
  public static toUnstage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
    const selected = new Map(StatusPaths.resolve(status, paths, all || StatusPaths.nameAll(paths), StatusPaths.isStaged).map(t => [GitPath.keyOf(t.text, t.bytes), t]));
    const result = [...selected.values()];
    for (const entry of status.entries) {
      if (entry.index !== FileState.Renamed || Object.isNull(entry.originalPath) || !selected.has(GitPath.keyOf(entry.path, entry.pathBytes)))
        continue;
      if (!selected.has(GitPath.keyOf(entry.originalPath, entry.originalPathBytes)))
        result.push(new GitPath(entry.originalPath, entry.originalPathBytes));
    }
    return StatusPaths.alone(status, result, StatusPaths.isStaged, t => Object.isNull(t.conflict) && StatusPaths.ADDED.includes(t.index));
  }

  // Refuses a path the status doesn't list, such as an ignored file, which git would stage by its exact path.
  public static requireListed(status: GitStatus, paths: readonly GitPath[]): void {
    const listed = new Set(status.entries.flatMap(t => [
      GitPath.keyOf(t.path, t.pathBytes), ...Object.isNull(t.originalPath) ? [] : [GitPath.keyOf(t.originalPath, t.originalPathBytes)]
    ]));
    const missing = paths.find(t => !listed.has(GitPath.keyOf(t.text, t.bytes)));
    if (!Object.isUndefined(missing))
      throw new ChangeMissingException(missing.text);
  }

  // The paths of the files that are gone from the worktree, by their bytes.
  public static deletedIn(status: GitStatus): ReadonlySet<string> {
    return new Set(status.entries.filter(t => StatusPaths.isDeleted(t)).map(t => StatusPaths.pathOf(t).raw));
  }

  // The files the paths name, each with its own bytes when its path isn't UTF-8. A `GitPath` names one file of the status, while a text names a file or a
  // folder, however it is spelled, and is refused when the status holds more than one that reads so.
  public static resolve(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    if (all)
      return status.entries.filter(belongs).map(t => StatusPaths.pathOf(t));
    const texts = new Map(status.entries.map(t => [t.path, StatusPaths.pathOf(t)]));
    const names = new Map(status.entries.map(t => [GitPath.keyOf(t.path, t.pathBytes), t.path]));
    const shared = StatusPaths.sharedNames(status);

    return paths.flatMap(path => {
      if (path instanceof GitPath) {
        if (names.get(GitPath.keyOf(path.text, path.bytes)) !== path.text)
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

  // The index can't hold a file and a folder of the same name. Every chosen path is written by itself, so the only other paths a write could change are those above or
  // below one it puts into the index. A choice is refused while such a path stays there.
  private static alone(status: GitStatus, paths: readonly GitPath[], belongs: (entry: StatusEntry) => boolean, isTakenOut: (entry: StatusEntry) => boolean): readonly GitPath[] {
    const chosen = new Set(paths.map(t => t.raw));
    const rows = status.entries.map(t => [StatusPaths.pathOf(t).raw, t] as const);
    const staying = new Map(rows.filter(([raw, t]) => !chosen.has(raw) && (!Object.isNull(t.conflict) || belongs(t))).map(([raw, t]) => [raw, t.path]));
    const takenOut = new Set(rows.filter(t => isTakenOut(t[1])).map(t => t[0]));
    const put = new Map(paths.filter(t => !takenOut.has(t.raw)).map(t => [t.raw, t.text]));
    const shared = [...put.keys()].map(t => StatusPaths.aboveOf(t, staying)).find(t => !Object.isUndefined(t))
      ?? [...staying.keys()].map(t => StatusPaths.aboveOf(t, put)).find(t => !Object.isUndefined(t));
    if (!Object.isUndefined(shared))
      throw new FolderTakenException(shared);
    return paths;
  }

  private static aboveOf(raw: string, others: ReadonlyMap<string, string>): string | undefined {
    for (let end = raw.indexOf(Resources.posixSeparator); end >= 0; end = raw.indexOf(Resources.posixSeparator, end + 1)) {
      const above = others.get(raw.slice(0, end));
      if (!Object.isUndefined(above))
        return above;
    }
    return undefined;
  }

  // Whether one of the texts names the repository's own folder, such as ".", which holds every change.
  private static nameAll(paths: readonly (string | GitPath)[]): boolean {
    return paths.some(t => Object.isString(t) && StatusPaths.plainOf(t) === "");
  }

  // The texts that more than one file or folder of the status is shown as. Only a text with the character that stands for invalid bytes can be one.
  private static sharedNames(status: GitStatus): ReadonlySet<string> {
    const bytes = new Map<string, string>();
    const shared = new Set<string>();
    for (const entry of status.entries) {
      if (!entry.path.includes(Resources.replacementCharacter))
        continue;
      const raw = StatusPaths.pathOf(entry).raw.split(Resources.posixSeparator);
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

  private static isDeleted(this: void, entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && entry.worktree === FileState.Deleted;
  }

  private static isChange(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Ignored;
  }
}
