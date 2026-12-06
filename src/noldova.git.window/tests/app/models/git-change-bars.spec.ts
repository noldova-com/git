/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { TextDocument } from "@noldova/code.editor";
import { DiffSide, DocumentDiff } from "@noldova/code.editor.diff";
import type { DiffBar } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { GitChangeBars } from "../../../src/app/models/git-change-bars.ts";

describe("GitChangeBars", () => {
  it("gives each change of the working tree a bar on its side, named by its place, to stage or revert it, and only to revert while staging is held", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a\nb\nc\nd"), TextDocument.fromText("a\nB\nc\nD"));
    await diff.settledAsync();
    const canStage: WritableSignal<boolean> = signal(true);
    const bars: GitChangeBars = new GitChangeBars(diff, false, canStage, true);
    const shown = (): readonly unknown[] => diff.changes.selectMany(t => bars.barsOf(t)).select((t: DiffBar) => [t.side, t.note, t.icon, t.actions.select(u => [u.id, u.label, u.icon]).toArray()]).toArray();

    const both: readonly unknown[] = shown();
    canStage.set(false);

    expect([both, shown()]).toEqual([
      [[DiffSide.Modified, "Change 1 of 2", null, [["stage", "Stage this change", "add"], ["revert", "Revert this change", "undo"]]],
        [DiffSide.Modified, "Change 2 of 2", null, [["stage", "Stage this change", "add"], ["revert", "Revert this change", "undo"]]]],
      [[DiffSide.Modified, "Change 1 of 2", null, [["revert", "Revert this change", "undo"]]], [DiffSide.Modified, "Change 2 of 2", null, [["revert", "Revert this change", "undo"]]]]
    ]);
  });

  it("gives each change of the index a bar to unstage it", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a"), TextDocument.fromText("b"));
    await diff.settledAsync();
    const bars: GitChangeBars = new GitChangeBars(diff, true, signal(true), true);

    expect(bars.barsOf(diff.changes.get(0)).select(t => [t.note, t.actions.select(u => u.id).toArray()]).toArray()).toEqual([["Change 1 of 1", ["unstage"]]]);
  });

  it("gives each change of a working tree file that can't be written only a bar to stage it", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a"), TextDocument.fromText(""));
    await diff.settledAsync();
    const bars: GitChangeBars = new GitChangeBars(diff, false, signal(true), false);

    expect(bars.barsOf(diff.changes.get(0)).select(t => [t.note, t.actions.select(u => u.id).toArray()]).toArray()).toEqual([["Change 1 of 1", ["stage"]]]);
  });
});
