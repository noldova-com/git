/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { DiffScopeKind, FileState, type LineCounts, type StatusEntry } from "@noldova/git.protocol";

import { GitFileGroupKind } from "../enums/git-file-group-kind.ts";
import { GitFileTone } from "../enums/git-file-tone.ts";
import type { GitFormatKind } from "../enums/git-format-kind.ts";
import { Resources } from "../../resources.ts";
import { GitFormatChange } from "./git-format-change.ts";

export class GitFileRow {
  public readonly group: GitFileGroupKind;
  public readonly path: string;
  public readonly pathBytes: string | undefined;
  public readonly directory: string;
  public readonly fileName: string;
  public readonly letter: string;
  public readonly tone: GitFileTone;
  public readonly counts: LineCounts | null;
  public readonly format: string | null;
  // What changed in the file when no line's text did.
  public readonly formats: readonly GitFormatKind[];
  public readonly kind: string | null;
  public readonly scope: DiffScopeKind;
  public readonly isSubmodule: boolean;
  // Whether the path names this file and no other: one that isn't UTF-8 only reads like its file's name, which another file can really have.
  public readonly isExact: boolean;

  public constructor(group: GitFileGroupKind, entry: StatusEntry, isExact: boolean = true) {
    const slash: number = entry.path.lastIndexOf(Resources.slash);
    const state: FileState = group === GitFileGroupKind.Staged ? entry.index : entry.worktree;

    this.group = group;
    this.path = entry.path;
    this.pathBytes = entry.pathBytes;
    this.directory = GitFileRow.shortFolderOf(entry.path.slice(0, slash + 1));
    this.fileName = entry.path.slice(slash + 1);
    this.letter = Object.isNull(entry.conflict) ? Resources.stateLetters[state] : Resources.conflictLetter;
    this.tone = Object.isNull(entry.conflict) ? GitFileRow.toneOf(state) : GitFileTone.Conflict;
    this.counts = group === GitFileGroupKind.Staged ? entry.indexCounts : group === GitFileGroupKind.Changes ? entry.worktreeCounts : null;
    this.formats = GitFormatChange.kindsOf(this.counts, group === GitFileGroupKind.Staged ? entry.indexExecutable : entry.worktreeExecutable);
    this.format = this.formats.length === 0 ? null : Resources.formatKinds(this.formats);
    this.kind = Object.isNull(entry.conflict) ? null : Resources.conflictKinds[entry.conflict];
    this.scope = group === GitFileGroupKind.Staged ? DiffScopeKind.Staged : DiffScopeKind.Worktree;
    this.isSubmodule = !Object.isNull(entry.submodule);
    this.isExact = isExact;
  }

  public get key(): string {
    return Resources.formatRowKey(this.group, this.path);
  }

  // Each row's own bytes, empty for a path that is UTF-8, when one of the paths can be shown for another file's too, or null when their texts are enough.
  public static bytesOf(rows: readonly GitFileRow[]): readonly string[] | null {
    return rows.some(t => t.path.includes(Resources.replacementCharacter)) ? rows.map(t => t.pathBytes ?? "") : null;
  }

  private static shortFolderOf(directory: string): string {
    const head: string = directory.slice(0, directory.indexOf(Resources.slash) + 1);
    const rest: readonly string[] = directory.slice(head.length).split(Resources.slash).filter(t => t !== "");
    const kept: string[] = [];
    for (const name of rest.toReversed()) {
      const dot: number = name.lastIndexOf(Resources.dot);
      const short: string = dot > 0 ? name.slice(dot + 1) : name;
      if (kept.length > 0 && [short, ...kept].join(Resources.slash).length > Resources.folderTailLength)
        break;
      kept.unshift(short);
      if (short !== name)
        break;
    }
    const tail: string = kept.join(Resources.slash);
    return tail === rest.join(Resources.slash) ? directory : `${head}${Resources.ellipsis}${Resources.slash}${tail}${Resources.slash}`;
  }

  private static toneOf(state: FileState): GitFileTone {
    switch (state) {
      case FileState.Added:
        return GitFileTone.Added;
      case FileState.Deleted:
        return GitFileTone.Removed;
      case FileState.Untracked:
        return GitFileTone.Untracked;
      default:
        return GitFileTone.Modified;
    }
  }
}
