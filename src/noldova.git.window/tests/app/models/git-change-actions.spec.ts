/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { TextDocument } from "@noldova/code.editor";
import { DocumentDiff, LineChange } from "@noldova/code.editor.diff";
import type { DiffAction, IDiffActions } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { GitChangeActions } from "../../../src/app/models/git-change-actions.ts";

describe("GitChangeActions", () => {
  it("gives each change of the working tree Stage this change and Revert this change, and only Revert this change while staging is held", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a\nb\nc\nd"), TextDocument.fromText("a\nB\nc\nD"));
    await diff.settledAsync();
    const canStage: WritableSignal<boolean> = signal(true);
    const actions: IDiffActions = new GitChangeActions(false, signal(true), canStage, true);
    const shown = (): readonly unknown[] => diff.changes.select(t => actions.actionsOf(t).select((u: DiffAction) => [u.id, u.label, u.icon]).toArray()).toArray();

    const both: readonly unknown[] = shown();
    canStage.set(false);

    expect([both, shown()]).toEqual([
      [[["stage", "Stage this change", "add"], ["revert", "Revert this change", "undo"]], [["stage", "Stage this change", "add"], ["revert", "Revert this change", "undo"]]],
      [[["revert", "Revert this change", "undo"]], [["revert", "Revert this change", "undo"]]]
    ]);
  });

  it("gives each change of the index Unstage this change only", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a"), TextDocument.fromText("b"));
    await diff.settledAsync();
    const actions: IDiffActions = new GitChangeActions(true, signal(true), signal(true), true);

    expect(actions.actionsOf(diff.changes.get(0)).select(t => [t.id, t.label, t.icon]).toArray()).toEqual([["unstage", "Unstage this change", "remove"]]);
  });

  it("gives each change of a working tree file that can't be written only Stage this change", async () => {
    using diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a"), TextDocument.fromText(""));
    await diff.settledAsync();
    const actions: IDiffActions = new GitChangeActions(false, signal(true), signal(true), false);

    expect(actions.actionsOf(diff.changes.get(0)).select(t => t.id).toArray()).toEqual(["stage"]);
  });

  it.each([true, false])("gives a change no action until the texts are compared, staged %s", staged => {
    const isCompared: WritableSignal<boolean> = signal(false);
    const actions: IDiffActions = new GitChangeActions(staged, isCompared, signal(true), true);
    const change: LineChange = new LineChange(0, 0, 1, 0, 1);

    const before: number = actions.actionsOf(change).count();
    isCompared.set(true);

    expect([before, actions.actionsOf(change).count()]).toEqual([0, staged ? 1 : 2]);
  });
});
