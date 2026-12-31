/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, type GitStatus, type StatusEntry } from "@noldova/git.protocol";

import { FolderTakenException } from "../exceptions/folder-taken.exception.ts";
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

  public static toStage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
    return StatusPaths.alone(status, StatusPaths.resolve(status, paths, all, StatusPaths.isChanged), false);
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
    return StatusPaths.alone(status, result, true);
  }

  // The paths without those under another of them. Git takes them with it, and when it puts a file back over a folder it finds nothing at their own paths and fails.
  public static outermost(paths: readonly GitPath[]): readonly GitPath[] {
    const taken = new Map(paths.map(t => [StatusPaths.rawOf(t.text, t.bytes), t.text]));

    return paths.filter(t => Object.isUndefined(StatusPaths.aboveOf(StatusPaths.rawOf(t.text, t.bytes), taken)));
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

  // The index can't hold a file and a folder of the same name, and git takes a path with everything under it. So when one has replaced the other, taking some of the
  // changes there can change others that aren't taken: those under a taken path, and those above a path the write puts into the index. Such a choice is refused.
  private static alone(status: GitStatus, paths: readonly GitPath[], isUnstage: boolean): readonly GitPath[] {
    const taken = new Map(paths.map(t => [StatusPaths.rawOf(t.text, t.bytes), t.text]));
    const others = new Map<string, string>();
    const added: string[] = [];
    for (const entry of status.entries) {
      const state = isUnstage ? entry.index : entry.worktree;
      if (Object.isNull(entry.conflict) && !StatusPaths.isChange(state))
        continue;
      const raw = StatusPaths.rawOf(entry.path, entry.pathBytes);
      const original = state === FileState.Renamed && !Object.isNull(entry.originalPath) ? entry.originalPath : null;
      const isTaken = taken.has(raw);
      if (!isTaken)
        others.set(raw, entry.path);
      else if (!Object.isNull(entry.conflict) || isUnstage === (state === FileState.Deleted))
        added.push(raw);
      if (Object.isNull(original))
        continue;
      const rawOriginal = StatusPaths.rawOf(original, entry.originalPathBytes);
      if (!isTaken)
        others.set(rawOriginal, original);
      else if (isUnstage)
        added.push(rawOriginal);
    }
    const above = [...others.keys()].map(t => StatusPaths.aboveOf(t, taken)).find(t => !Object.isUndefined(t))
      ?? added.map(t => StatusPaths.aboveOf(t, others)).find(t => !Object.isUndefined(t));
    if (!Object.isUndefined(above))
      throw new FolderTakenException(above);
    return paths;
  }

  private static aboveOf(raw: string, taken: ReadonlyMap<string, string>): string | undefined {
    for (let end = raw.indexOf(Resources.posixSeparator); end >= 0; end = raw.indexOf(Resources.posixSeparator, end + 1)) {
      const above = taken.get(raw.slice(0, end));
      if (!Object.isUndefined(above))
        return above;
    }
    return undefined;
  }

  // The path's bytes, one character each, which tells every two paths apart and keeps the separators.
  private static rawOf(text: string, bytes: string | undefined): string {
    return GitPath.toBytes(text, bytes).toString(Resources.latin1Encoding);
  }

  // The texts that more than one file or folder of the status is shown as. Only a text with the character that stands for invalid bytes can be one.
  private static sharedNames(status: GitStatus): ReadonlySet<string> {
    const bytes = new Map<string, string>();
    const shared = new Set<string>();
    for (const entry of status.entries) {
      if (!entry.path.includes(Resources.replacementCharacter))
        continue;
      const raw = StatusPaths.rawOf(entry.path, entry.pathBytes).split(Resources.posixSeparator);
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
