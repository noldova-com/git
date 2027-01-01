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
import type { IListedFiles } from "../interfaces/i-listed-files.ts";
import { Resources } from "../resources.ts";
import { GitPath } from "./git-path.ts";

export class StatusPaths {
  // The kinds of a staged change whose path HEAD doesn't have.
  private static readonly ADDED: readonly FileState[] = [FileState.Added, FileState.Renamed, FileState.Copied];
  // The kinds of a change whose path the index doesn't have.
  private static readonly ABSENT: readonly FileState[] = [FileState.Deleted, FileState.Untracked, FileState.Ignored];

  public static isChanged(this: void, entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && StatusPaths.isChange(entry.worktree);
  }

  public static isStaged(this: void, entry: StatusEntry): boolean {
    return Object.isNull(entry.conflict) && StatusPaths.isChange(entry.index) && entry.index !== FileState.Untracked;
  }

  public static isDiscardable(this: void, entry: StatusEntry): boolean {
    return StatusPaths.isChanged(entry) && Object.isNull(entry.submodule);
  }

  public static pathOf(this: void, entry: StatusEntry): GitPath {
    return new GitPath(entry.path, entry.pathBytes);
  }

  // The path a staged rename moved the file from, or null for any other change and for a path that isn't UTF-8, which its text doesn't name.
  public static originalOf(status: GitStatus, path: string): string | null {
    return status.entries.find(t => t.path === path && t.index === FileState.Renamed && Object.isUndefined(t.pathBytes ?? t.originalPathBytes))?.originalPath ?? null;
  }

  // The listed files by their paths' keys, each with what its path selects by: its two states, its conflict and the file a rename moved it from.
  public static statesIn(entries: readonly StatusEntry[]): ReadonlyMap<string, string> {
    return new Map(entries.map(t => [GitPath.keyOf(t.path, t.pathBytes), JSON.stringify([t.index, t.worktree, t.conflict, t.originalPath, t.originalPathBytes ?? null])]));
  }

  // The changed files of the worktree the paths name, each rename with the file it came from, refused when a file or a folder among them needs the place of one that
  // stays in the index. All of them, or those in a folder, are only the listed ones, when they are given, so a file that came after the list was shown stays out.
  // What a path named by itself stages has to be listed the same way: a file in the place of a listed folder, or a rename that takes a file out the list showed apart, is refused.
  public static toStage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean, listed: IListedFiles | null = null): readonly GitPath[] {
    const changes = Object.isNull(listed) ? null : StatusPaths.changesIn(listed.entries);
    const taken = StatusPaths.changedBy(status, paths, all, changes);
    if (!Object.isNull(changes))
      StatusPaths.requireListed(status, taken, changes);

    return StatusPaths.alone(status, taken, StatusPaths.deletedIn(status));
  }

  // The staged files the paths name, with a rename's old file and refused as `toStage` does.
  public static toUnstage(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
    const taken = StatusPaths.stagedBy(status, paths, all);
    const added = new Set(status.entries.filter(t => StatusPaths.ADDED.includes(t.index)).map(t => StatusPaths.pathOf(t).raw));

    return StatusPaths.alone(status, taken, added);
  }

  // Refuses a stage's paths when they select a file they didn't select in the list that was shown, such as a text that is another file in another spelling, or one that
  // has no change any more. The status may list fewer files of a folder than were shown.
  public static requireStagedAsShown(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean, shown: IListedFiles): void {
    StatusPaths.requireAsShown(status, StatusPaths.changedBy(status, paths, all, StatusPaths.changesIn(shown.entries)), shown, StatusPaths.changedBy(shown, paths, all, null));
  }

  // Refuses an unstage's paths as `requireStagedAsShown` does a stage's.
  public static requireUnstagedAsShown(status: GitStatus, paths: readonly (string | GitPath)[], all: boolean, shown: IListedFiles): void {
    StatusPaths.requireAsShown(status, StatusPaths.stagedBy(status, paths, all), shown, StatusPaths.stagedBy(shown, paths, all));
  }

  // Refuses to put paths into the index above or below one that stays there, both by their bytes with their texts: the index can't hold a file and a folder of the same
  // name, and git would drop the one that stays.
  public static requireRoom(put: ReadonlyMap<string, string>, staying: ReadonlyMap<string, string>): void {
    const shared = [...put.keys()].map(t => StatusPaths.aboveOf(t, staying)).find(t => !Object.isUndefined(t))
      ?? [...staying.keys()].map(t => StatusPaths.aboveOf(t, put)).find(t => !Object.isUndefined(t));
    if (!Object.isUndefined(shared))
      throw new FolderTakenException(shared);
  }

  // Refuses a path Stage can take nothing from, such as an ignored file, which git would stage by its exact path, also where the index lost a file of that path.
  public static requireStageable(status: GitStatus, paths: readonly GitPath[]): void {
    StatusPaths.requireOneOf(status, paths, StatusPaths.isChanged, t => t.worktree);
  }

  // Refuses a path Unstage can take nothing from, such as a new file.
  public static requireUnstageable(status: GitStatus, paths: readonly GitPath[]): void {
    StatusPaths.requireOneOf(status, paths, StatusPaths.isStaged, t => t.index);
  }

  // The paths of the files that are gone from the worktree, by their bytes, the old file of a rename git sees there among them.
  public static deletedIn(status: GitStatus): ReadonlySet<string> {
    return new Set(status.entries.flatMap(t => [...t.worktree === FileState.Deleted ? [StatusPaths.pathOf(t)] : [], ...StatusPaths.originalIn(t, t.worktree)]).map(t => t.raw));
  }

  // The files the paths name, each with its own bytes when its path isn't UTF-8. A `GitPath` names one file of the status, while a text names a file or a
  // folder, however it is spelled, and is refused when the status holds more than one that reads so, or was cut and so may. The old files a rename left count too where the caller takes them.
  public static resolve(status: IListedFiles, paths: readonly (string | GitPath)[], all: boolean, belongs: (entry: StatusEntry) => boolean,
    originals: readonly GitPath[] = []): readonly GitPath[] {
    if (all)
      return status.entries.filter(belongs).map(t => StatusPaths.pathOf(t));
    const listed = [...originals, ...status.entries.map(t => StatusPaths.pathOf(t))];
    const texts = new Map(listed.map(t => [t.text, t]));
    const names = new Map(listed.map(t => [GitPath.keyOf(t.text, t.bytes), t.text]));
    const shared = StatusPaths.sharedNames(listed);

    return paths.flatMap(path => {
      if (path instanceof GitPath) {
        if (names.get(GitPath.keyOf(path.text, path.bytes)) !== path.text)
          throw new StatusMovedException();
        return [path];
      }
      for (const name of new Set([path, StatusPaths.plainOf(path), StatusPaths.plainOf(path.replaceAll(Resources.backslash, Resources.posixSeparator))])) {
        const isShared = shared.has(name);
        if (isShared || (status.truncated && name.includes(Resources.replacementCharacter)))
          throw new NameSharedException(path, isShared);
        const known = texts.get(name);
        const found = Object.isUndefined(known) ? StatusPaths.under(status, name, belongs) : [known];
        if (found.length > 0)
          return found;
      }
      return [new GitPath(path, undefined)];
    });
  }

  // The files changed in the worktree by their paths' keys, each with the key of the file a rename there moved it from, or nothing.
  private static changesIn(entries: readonly StatusEntry[]): ReadonlyMap<string, string> {
    return new Map(entries.filter(t => StatusPaths.isChanged(t)).map(t => [GitPath.keyOf(t.path, t.pathBytes), StatusPaths.sourceOf(t)]));
  }

  // The changed files the paths name, of the shown changes when they are given, each rename with the file it came from.
  private static changedBy(status: IListedFiles, paths: readonly (string | GitPath)[], all: boolean, changes: ReadonlyMap<string, string> | null): readonly GitPath[] {
    const belongs = (entry: StatusEntry): boolean => StatusPaths.isChanged(entry) && changes?.has(GitPath.keyOf(entry.path, entry.pathBytes)) !== false;
    const selected = StatusPaths.resolve(status, paths, all || StatusPaths.nameAll(paths), belongs, StatusPaths.originalsIn(status, t => t.worktree));
    return StatusPaths.withOriginals(status, selected, t => t.worktree);
  }

  // The staged files the paths name, each rename with the file it came from.
  private static stagedBy(status: IListedFiles, paths: readonly (string | GitPath)[], all: boolean): readonly GitPath[] {
    const selected = StatusPaths.resolve(status, paths, all || StatusPaths.nameAll(paths), StatusPaths.isStaged, StatusPaths.originalsIn(status, t => t.index));
    return StatusPaths.withOriginals(status, selected, t => t.index);
  }

  private static requireAsShown(status: IListedFiles, taken: readonly GitPath[], shown: IListedFiles, takenThen: readonly GitPath[]): void {
    const then = new Set(takenThen.map(t => t.raw));
    const [now, before] = [StatusPaths.namesIn(status), StatusPaths.namesIn(shown)];
    if (taken.some(t => !then.has(t.raw) || (before.has(t.raw) && !now.has(t.raw))))
      throw new StatusMovedException();
  }

  // Every path the list names by its bytes, the old file of a rename among them.
  private static namesIn(status: IListedFiles): ReadonlySet<string> {
    return new Set(status.entries.flatMap(t => [StatusPaths.pathOf(t), ...StatusPaths.originalIn(t, t.index), ...StatusPaths.originalIn(t, t.worktree)]).map(t => t.raw));
  }

  private static requireListed(status: GitStatus, taken: readonly GitPath[], changes: ReadonlyMap<string, string>): void {
    const raws = new Set(taken.map(t => t.raw));
    for (const entry of status.entries.filter(t => StatusPaths.isChanged(t)))
      if ([StatusPaths.pathOf(entry), ...StatusPaths.originalIn(entry, entry.worktree)].some(t => raws.has(t.raw))
        && changes.get(GitPath.keyOf(entry.path, entry.pathBytes)) !== StatusPaths.sourceOf(entry))
        throw new StatusMovedException();
  }

  private static sourceOf(entry: StatusEntry): string {
    return StatusPaths.originalIn(entry, entry.worktree).map(t => GitPath.keyOf(t.text, t.bytes)).join("");
  }

  // A path is taken for its change of the kind, or changes nothing because the index holds it already; a conflicted one is held too. The old file of a rename counts on
  // the rename's side alone.
  private static requireOneOf(status: GitStatus, paths: readonly GitPath[], belongs: (entry: StatusEntry) => boolean, stateOf: (entry: StatusEntry) => FileState): void {
    const taken = new Set(status.entries.flatMap(t => [
      ...belongs(t) || !StatusPaths.ABSENT.includes(t.index) ? [StatusPaths.pathOf(t)] : [], ...StatusPaths.originalIn(t, stateOf(t))
    ]).map(t => t.raw));
    const missing = paths.find(t => !taken.has(t.raw));
    if (!Object.isUndefined(missing))
      throw new ChangeMissingException(missing.text);
  }

  // The paths, which take the place of nothing that stays in the index. Every one is written by itself, so the only others a write could change are above or below one it
  // puts in. What stays is every path the index holds, staged or not, such as one git add -N marked.
  private static alone(status: GitStatus, paths: readonly GitPath[], takenOut: ReadonlySet<string>): readonly GitPath[] {
    const chosen = new Set(paths.map(t => t.raw));
    const held = status.entries.flatMap(t => [...StatusPaths.ABSENT.includes(t.index) ? [] : [StatusPaths.pathOf(t)], ...StatusPaths.originalIn(t, t.worktree)]);
    StatusPaths.requireRoom(new Map(paths.filter(t => !takenOut.has(t.raw)).map(t => [t.raw, t.text])),
      new Map(held.filter(t => !chosen.has(t.raw)).map(t => [t.raw, t.text])));
    return paths;
  }

  // The paths once each, then the old file of every rename among them on the side given.
  private static withOriginals(status: IListedFiles, paths: readonly GitPath[], stateOf: (entry: StatusEntry) => FileState): readonly GitPath[] {
    const selected = new Map(paths.map(t => [t.raw, t]));
    const originals = status.entries.filter(t => selected.has(StatusPaths.pathOf(t).raw)).flatMap(t => StatusPaths.originalIn(t, stateOf(t)));

    return [...new Map([...selected, ...originals.map(t => [t.raw, t] as const)]).values()];
  }

  private static originalsIn(status: IListedFiles, stateOf: (entry: StatusEntry) => FileState): readonly GitPath[] {
    return status.entries.flatMap(t => StatusPaths.originalIn(t, stateOf(t)));
  }

  // The file a rename came from, for the side whose state is given, or none.
  private static originalIn(entry: StatusEntry, state: FileState): readonly GitPath[] {
    return state === FileState.Renamed && !Object.isNull(entry.originalPath) ? [new GitPath(entry.originalPath, entry.originalPathBytes)] : [];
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

  // The texts that more than one of the files, or of the folders they are in, is shown as. Only a text with the character that stands for invalid bytes can be one.
  private static sharedNames(paths: readonly GitPath[]): ReadonlySet<string> {
    const bytes = new Map<string, string>();
    const shared = new Set<string>();
    for (const path of paths) {
      if (!path.text.includes(Resources.replacementCharacter))
        continue;
      const raw = path.raw.split(Resources.posixSeparator);
      const names = path.text.split(Resources.posixSeparator);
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

  private static under(status: IListedFiles, folder: string, belongs: (entry: StatusEntry) => boolean): readonly GitPath[] {
    const prefix: string = `${folder}${Resources.posixSeparator}`;

    return status.entries.filter(t => belongs(t) && t.path.startsWith(prefix)).map(t => StatusPaths.pathOf(t));
  }

  private static isChange(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Ignored;
  }
}
