/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { FileState, type GitStatus, LineCounts, StatusEntry } from "@noldova/git.protocol";

import { GitStatusCounts } from "../../../src/app/models/git-status-counts.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitStatusCounts", () => {
  const counts: LineCounts = new LineCounts(4, 2);
  const countsOf = (status: GitStatus): readonly unknown[] => status.entries.map(t => [t.path, t.indexCounts?.toJson() ?? null, t.worktreeCounts?.toJson() ?? null]);

  it("gives each uncounted entry the counts the shown status had for the same path in the same states, and keeps the rest of the status", () => {
    const shown: GitStatus = GitFixtures.status([
      GitFixtures.entry("same.ts", FileState.Modified, FileState.Modified, counts),
      GitFixtures.entry("restaged.ts", FileState.Unmodified, FileState.Modified, counts),
      GitFixtures.entry("cleaned.ts", FileState.Modified, FileState.Modified, counts),
      GitFixtures.entry("gone.ts", FileState.Unmodified, FileState.Modified, counts)
    ]);
    const entries: readonly StatusEntry[] = [
      GitFixtures.entry("same.ts", FileState.Modified, FileState.Modified, null),
      GitFixtures.entry("restaged.ts", FileState.Modified, FileState.Unmodified, null),
      GitFixtures.entry("cleaned.ts", FileState.Modified, FileState.Unmodified, null),
      GitFixtures.entry("new.ts", FileState.Unmodified, FileState.Modified, null)
    ];
    const next: GitStatus = GitFixtures.status(entries, null, { branch: "work", fingerprint: "f2", head: null });

    const carried: GitStatus = GitStatusCounts.carried(next, shown);

    expect(countsOf(carried)).toEqual([["same.ts", { added: 4, removed: 2 }, { added: 4, removed: 2 }], ["restaged.ts", null, null], ["cleaned.ts", null, null],
      ["new.ts", null, null]]);
    expect([carried.branch, carried.head, carried.fingerprint, carried.entries.map(t => [t.index, t.worktree])])
      .toEqual(["work", null, "f2", entries.map(t => [t.index, t.worktree])]);
  });

  it("gives no entry the counts of another whose path only reads the same", () => {
    const odd = (bytes: string | undefined, worktreeCounts: LineCounts | null): StatusEntry =>
      new StatusEntry("a\ufffd", bytes, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, worktreeCounts);
    const shown: GitStatus = GitFixtures.status([odd(undefined, new LineCounts(1, 0)), odd("Yf8=", new LineCounts(2, 0)), odd("Yf4=", new LineCounts(3, 0))]);

    const carried: GitStatus = GitStatusCounts.carried(GitFixtures.status(["Yf4=", undefined, "Yf0=", "Yf8="].map(t => odd(t, null))), shown);

    expect(carried.entries.map(t => t.worktreeCounts?.added ?? null)).toEqual([3, 1, null, 2]);
  });

  it("answers the uncounted status itself when nothing is shown, or the shown status has no counts", () => {
    const next: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified, null)]);

    expect([GitStatusCounts.carried(next, null), GitStatusCounts.carried(next, next)]).toEqual([next, next]);
    expect(GitStatusCounts.carried(next, null)).toBe(next);
  });
});
