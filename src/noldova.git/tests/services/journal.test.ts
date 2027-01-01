/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import type { JsonValue } from "@noldova/context.json";
import { GitRefMove, UndoMode } from "@noldova/git.protocol";

import { RefSnapshot } from "../../src/models/ref-snapshot.ts";
import { WriteCheckpoint } from "../../src/models/write-checkpoint.ts";
import { Journal } from "../../src/services/journal.ts";

describe("Journal", () => {
  const a = "0123456789abcdef0123456789abcdef01234567";
  const b = "89abcdef0123456789abcdef0123456789abcdef";
  const c = "fedcba9876543210fedcba9876543210fedcba98";
  const snapshot = (branch: string | null, head: string | null, refs: Record<string, string>, index: string | null = null): RefSnapshot =>
    new RefSnapshot(branch, head, new Map(Object.entries(refs)), index);
  const clock = (): Date => new Date("2026-11-22T20:15:00.123Z");

  test("records the refs a write moved, created and deleted, with HEAD itself when it was detached, at the second the write ended", () => {
    const journal = new Journal(clock);
    const before = snapshot(null, a, { "refs/heads/main": a, "refs/tags/old": b });
    const after = snapshot("main", b, { "refs/heads/main": b, "refs/heads/new": c });

    const entry = journal.record("/r/.git", "/r/.git", "git.switchBranch", UndoMode.Switch, before, after);

    assert.deepEqual([entry.id, entry.method, entry.at, entry.branch, entry.branchAfter, entry.undo], ["1", "git.switchBranch", "2026-11-22T20:15:00Z", null, "main", UndoMode.Switch]);
    assert.deepEqual(entry.moves, [new GitRefMove("HEAD", a, b), new GitRefMove("refs/heads/main", a, b), new GitRefMove("refs/heads/new", null, c), new GitRefMove("refs/tags/old", b, null)]);
    assert.deepEqual(journal.read("/r/.git").entries, [entry]);
    assert.deepEqual(new Journal().record("/r/.git", "/r/.git", "git.push", UndoMode.None, before, before).moves, []);
  });

  test("keeps which branches a write made already had branch settings before it, and forgets them with the entry", () => {
    const journal = new Journal(clock, () => 1);
    const before = new RefSnapshot("main", a, new Map([["refs/heads/main", a]]), null, new Set(["main", "kept"]));
    const after = new RefSnapshot("kept", a, new Map([["refs/heads/main", a], ["refs/heads/kept", a], ["refs/heads/fresh", a]]), null, new Set(["main", "kept", "fresh"]));

    const entry = journal.record("/r/.git", "/r/.git", "git.createBranch", UndoMode.Switch, before, after);
    const settled = journal.settledBeforeOf(entry.id);
    const none = journal.settledBeforeOf(journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, before, before).id);

    assert.deepEqual([settled, none, journal.settledBeforeOf(entry.id)], [["kept"], [], []]);
  });

  test("takes which branches had settings before a write as unknown when the snapshot before it couldn't read them", () => {
    const journal = new Journal(clock);
    const before = new RefSnapshot("main", a, new Map([["refs/heads/main", a]]), null, null);
    const after = new RefSnapshot("fresh", a, new Map([["refs/heads/main", a], ["refs/heads/fresh", a]]), null, new Set(["fresh"]));

    const made = journal.record("/r/.git", "/r/.git", "git.createBranch", UndoMode.Switch, before, after);
    const other = journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, before, before);

    assert.deepEqual([journal.settledBeforeOf(made.id), journal.settledBeforeOf(other.id)], [null, []]);
  });

  test("keeps an index write's trees, takes one whose index couldn't be read as not undoable, and keeps no trees for other writes", () => {
    const journal = new Journal(clock);
    const read = journal.record("/r/.git", "/r/.git", "git.stage", UndoMode.Index, snapshot("main", a, {}, b), snapshot("main", a, {}, c));
    const unread = journal.record("/r/.git", "/r/.git", "git.stage", UndoMode.Index, snapshot("main", a, {}, null), snapshot("main", a, {}, c));
    const later = journal.record("/r/.git", "/r/.git", "git.stage", UndoMode.Index, snapshot("main", a, {}, b), snapshot("main", a, {}, null));
    const other = journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, snapshot("main", a, {}, b), snapshot("main", a, {}, c));

    assert.deepEqual([read.undo, read.indexBefore, read.indexAfter], [UndoMode.Index, b, c]);
    assert.deepEqual([unread.undo, unread.indexBefore, unread.indexAfter], [UndoMode.None, null, null]);
    assert.deepEqual([later.undo, later.indexBefore], [UndoMode.None, null]);
    assert.deepEqual([other.undo, other.indexBefore], [UndoMode.Refs, null]);
  });

  test("keeps a stash apply's tree before, its tree after only when git could write it, its checkpoint and the stash a pop dropped, or none of it when the tree before is unread", () => {
    const journal = new Journal(clock);
    const checkpoint = new WriteCheckpoint("c-1", ["a.txt"]);
    const pop = journal.record("/r/.git", "/r/.git", "git.stashPop", UndoMode.StashApply, snapshot("main", a, {}, b), snapshot("main", a, {}, c), checkpoint, a);
    const conflicted = journal.record("/r/.git", "/r/.git", "git.stashApply", UndoMode.StashApply, snapshot("main", a, {}, b), snapshot("main", a, {}, null), checkpoint);
    const unread = journal.record("/r/.git", "/r/.git", "git.stashPop", UndoMode.StashApply, snapshot("main", a, {}, null), snapshot("main", a, {}, c), checkpoint, a);
    const drop = journal.record("/r/.git", "/r/.git", "git.stashDrop", UndoMode.StashDrop, snapshot("main", a, {}, null), snapshot("main", a, {}, null), null, a);

    assert.deepEqual([pop.undo, pop.indexBefore, pop.indexAfter, pop.checkpoint, pop.paths, pop.stash], [UndoMode.StashApply, b, c, "c-1", ["a.txt"], a]);
    assert.deepEqual([conflicted.undo, conflicted.indexBefore, conflicted.indexAfter, conflicted.stash], [UndoMode.StashApply, b, null, null]);
    assert.deepEqual([unread.undo, unread.indexBefore, unread.checkpoint, unread.paths, unread.stash], [UndoMode.None, null, null, [], null]);
    assert.deepEqual([drop.undo, drop.indexBefore, drop.stash], [UndoMode.StashDrop, null, a]);
  });

  test("keeps what a stash apply's paths held after it while its entry is kept, none for an unread one or another write, and forgets it with the entry", () => {
    const journal = new Journal(clock, () => 3);
    const applied = new Map<string, string | null>([["a.txt", "file:1"], ["gone.txt", null]]);
    const checkpoint = new WriteCheckpoint("c-1", ["a.txt", "gone.txt"], applied);
    const trimmed = journal.record("/r/.git", "/r/.git", "git.stashPop", UndoMode.StashApply, snapshot("main", a, {}, b), snapshot("main", a, {}, c), checkpoint, a);
    const removed = journal.record("/r/.git", "/r/.git", "git.stashApply", UndoMode.StashApply, snapshot("main", a, {}, b), snapshot("main", a, {}, c), checkpoint);
    const unread = journal.record("/r/.git", "/r/.git", "git.stashApply", UndoMode.StashApply, snapshot("main", a, {}, null), snapshot("main", a, {}, c), checkpoint);
    const held = [journal.appliedOf(trimmed.id), journal.appliedOf(removed.id), journal.appliedOf(unread.id)];
    journal.remove("/r/.git", removed.id);
    const other = journal.record("/r/.git", "/r/.git", "git.discard", UndoMode.Checkpoint, snapshot("main", a, {}), snapshot("main", a, {}), new WriteCheckpoint("c-2", ["a.txt"]));
    const heldAfterRemove = [journal.appliedOf(trimmed.id), journal.appliedOf(removed.id), journal.appliedOf(other.id)];
    journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, snapshot("main", a, {}), snapshot("main", b, {}));

    assert.deepEqual(held, [applied, applied, null]);
    assert.deepEqual(heldAfterRemove, [applied, null, null]);
    assert.deepEqual([journal.appliedOf(trimmed.id), journal.read("/r/.git").entries.map(t => t.id)], [null, [unread.id, other.id, "5"]]);
  });

  test("keeps the commit that was checked out before a switch while its entry is kept, and nothing for a detached HEAD or another write", () => {
    const journal = new Journal(clock, () => 3);
    const main = { "refs/heads/main": a, "refs/heads/topic": b };
    const trimmed = journal.record("/r/.git", "/r/.git", "git.switchBranch", UndoMode.Switch, snapshot("main", a, main), snapshot("topic", b, { ...main, "refs/heads/main": c }));
    const removed = journal.record("/r/.git", "/r/.git", "git.switchBranch", UndoMode.Switch, snapshot("main", a, main), snapshot("topic", b, main));
    const detached = journal.record("/r/.git", "/r/.git", "git.switchBranch", UndoMode.Switch, snapshot(null, a, main), snapshot("topic", b, main));
    const held = [trimmed, removed, detached].map(t => journal.returnOf(t.id));
    journal.remove("/r/.git", removed.id);
    const unborn = journal.record("/r/.git", "/r/.git", "git.switchBranch", UndoMode.Switch, snapshot("start", null, main), snapshot("topic", b, main));
    const commit = journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, snapshot("main", a, main), snapshot("main", b, { "refs/heads/main": b }));

    assert.deepEqual(held, [a, a, null]);
    assert.deepEqual([trimmed, removed, unborn, commit].map(t => journal.returnOf(t.id)), [null, null, null, null]);
  });

  test("keeps as many writes as the setting asks, and 50 when it isn't a whole number from 1 to 500", () => {
    let limit: JsonValue = 10;
    const journal = new Journal(clock, () => limit);
    const write = (): void => void journal.record("/r/.git", "/r/.git", "git.commit", UndoMode.Refs, snapshot("main", a, {}), snapshot("main", b, {}));

    for (let i = 0; i < 12; i++)
      write();
    assert.equal(journal.read("/r/.git").entries.length, 10);
    assert.equal(journal.read("/r/.git").entries[0]?.id, "3");
    for (const value of [0, -1, 501, 10.5, "20", null]) {
      limit = value;
      assert.equal(Journal.limitOf(limit), 50);
    }
    assert.equal(Journal.limitOf(500), 500);
    assert.equal(Journal.limitOf(1), 1);
  });

  test("tells which worktree an entry was written in until it is taken out, and none for an entry it never kept", () => {
    const journal = new Journal(clock);
    const same = snapshot("main", a, {});
    const entry = journal.record("/r/.git", "/r/.git/worktrees/second", "git.commit", UndoMode.Refs, same, same);
    const kept = journal.worktreeOf(entry.id);
    journal.remove("/r/.git", entry.id);

    assert.deepEqual([kept, journal.worktreeOf(entry.id), journal.worktreeOf("unknown")], ["/r/.git/worktrees/second", null, null]);
  });

  test("keeps each repository's last 50 writes apart, finds one by its id, and takes an undone one out", () => {
    const journal = new Journal(clock);
    const same = snapshot("main", a, {});
    for (let index = 0; index < 51; index += 1)
      journal.record("/r/.git", "/r/.git", "git.push", UndoMode.None, same, same);
    const other = journal.record("/s/.git", "/s/.git", "git.push", UndoMode.None, same, same);

    assert.deepEqual(journal.read("/r/.git").entries.map(t => t.id).slice(0, 2), ["2", "3"]);
    assert.equal(journal.read("/r/.git").entries.length, 50);
    assert.deepEqual(journal.read("/s/.git").entries, [other]);
    assert.deepEqual(journal.read("/t/.git").entries, []);
    assert.equal(journal.find("/s/.git", other.id), other);
    assert.equal(journal.find("/r/.git", other.id), null);
    assert.equal(journal.find("/t/.git", other.id), null);

    journal.remove("/s/.git", other.id);
    journal.remove("/t/.git", other.id);
    assert.deepEqual(journal.read("/s/.git").entries, []);
    assert.deepEqual(journal.read("/t/.git").entries, []);
  });
});
