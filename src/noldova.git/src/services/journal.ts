/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { GitJournal, GitJournalEntry, UndoMode } from "@noldova/git.protocol";

import type { IWriteCheckpoint } from "../interfaces/i-write-checkpoint.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import { Resources } from "../resources.ts";

export class Journal {
  private readonly entries: Map<string, GitJournalEntry[]> = new Map();
  private readonly worktrees: Map<string, string> = new Map();
  private readonly settled: Map<string, readonly string[] | null> = new Map();

  private readonly applied: Map<string, ReadonlyMap<string, string | null>> = new Map();
  private readonly returns: Map<string, string | null> = new Map();
  private readonly now: () => Date;
  private readonly limit: () => JsonValue;
  private next: number = 1;

  public constructor(now: () => Date = () => new Date(), limit: () => JsonValue = () => Resources.journalLimit) {
    this.now = now;
    this.limit = limit;
  }

  public static limitOf(value: JsonValue): number {
    return Object.isNumber(value) && Number.isInteger(value) && value >= Resources.journalLimitMinimum && value <= Resources.journalLimitMaximum
      ? value
      : Resources.journalLimit;
  }

  public record(
    commonGitFolder: string,
    gitFolder: string,
    method: string,
    undo: UndoMode,
    before: RefSnapshot,
    after: RefSnapshot,
    checkpoint: IWriteCheckpoint | null = null,
    dropped: string | null = null): GitJournalEntry {
    const reads = RefSnapshot.readsIndex(undo);
    const indexBefore = reads ? before.index : null;
    const indexAfter = reads ? after.index : null;
    const kept = undo === UndoMode.Index ? !Object.isNull(indexBefore) && !Object.isNull(indexAfter) : undo !== UndoMode.StashApply || !Object.isNull(indexBefore);
    const entry = new GitJournalEntry(
      String(this.next++),
      method,
      this.now().toISOString().replace(Resources.millisecondsPattern, Resources.utcSuffix),
      before.branch,
      after.branch,
      RefSnapshot.movesBetween(before, after),
      kept ? undo : UndoMode.None,
      kept ? indexBefore : null,
      kept ? indexAfter : null,
      kept ? checkpoint?.id ?? null : null,
      kept ? checkpoint?.paths ?? [] : [],
      kept ? dropped : null);
    const list = this.entries.get(commonGitFolder) ?? [];
    list.push(entry);
    this.worktrees.set(entry.id, gitFolder);
    const applied = checkpoint?.applied ?? null;
    if (kept && !Object.isNull(applied))
      this.applied.set(entry.id, applied);
    if (undo === UndoMode.Switch && !Object.isNull(before.branch))
      this.returns.set(entry.id, after.valueOf(Resources.formatBranchRef(before.branch)));
    const made = RefSnapshot.madeBranchesOf(entry.moves);
    const had = before.settings;
    const settled = Object.isNull(had) ? null : made.filter(t => had.has(t));
    if (made.length > 0 && (Object.isNull(settled) || settled.length > 0))
      this.settled.set(entry.id, settled);
    for (const dropped of list.splice(0, Math.max(0, list.length - Journal.limitOf(this.limit())))) {
      this.worktrees.delete(dropped.id);
      this.settled.delete(dropped.id);
      this.applied.delete(dropped.id);
      this.returns.delete(dropped.id);
    }
    this.entries.set(commonGitFolder, list);
    return entry;
  }

  public read(commonGitFolder: string, checkpoints: boolean = false): GitJournal {
    return new GitJournal([...this.entries.get(commonGitFolder) ?? []], checkpoints);
  }

  public find(commonGitFolder: string, id: string): GitJournalEntry | null {
    return this.entries.get(commonGitFolder)?.find(t => t.id === id) ?? null;
  }

  public worktreeOf(id: string): string | null {
    return this.worktrees.get(id) ?? null;
  }

  public settledBeforeOf(id: string): readonly string[] | null {
    const settled = this.settled.get(id);
    return Object.isUndefined(settled) ? [] : settled;
  }

  // The commit of the branch a switch left, as the switch left it, or null when it had none.
  public returnOf(id: string): string | null {
    return this.returns.get(id) ?? null;
  }

  // What each path a stash's apply or pop changed held just after it, for its undo to tell whether one changed since;
  // null for any other entry, or when the apply's checkpoint noted nothing.
  public appliedOf(id: string): ReadonlyMap<string, string | null> | null {
    return this.applied.get(id) ?? null;
  }

  public remove(commonGitFolder: string, id: string): void {
    const list = this.entries.get(commonGitFolder) ?? [];
    this.entries.set(commonGitFolder, list.filter(t => t.id !== id));
    this.worktrees.delete(id);
    this.settled.delete(id);
    this.applied.delete(id);
    this.returns.delete(id);
  }
}
