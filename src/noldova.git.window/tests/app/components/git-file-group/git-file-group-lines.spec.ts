/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";
import { ConflictKind, type DiffFile, FileState, GitDiff, LineKind } from "@noldova/git.protocol";
import { describe, expect, it, vi } from "vitest";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent's chosen lines", () => {
  const entries = [
    GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    GitFixtures.entry("src/b.ts", FileState.Modified, FileState.Unmodified),
    GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified)
  ];

  it("chooses added and removed lines, stages a hunk's chosen lines or the whole hunk, and unstages a staged file's hunk, its action at the hunk's end", async () => {
    const files: readonly DiffFile[] = [
      GitFixtures.diff("docs/c.md", new FixtureLine(LineKind.Context, "a"), new FixtureLine(LineKind.Removed, "b"), new FixtureLine(LineKind.Added, "c")),
      GitFixtures.diff("src/b.ts", new FixtureLine(LineKind.Context, "a"), new FixtureLine(LineKind.Removed, "old"), new FixtureLine(LineKind.Added, "c"))
    ].flatMap(t => t.files);
    const hunksOf = (path: string): readonly JsonObject[] => files.filter(t => t.path === path).flatMap(t => t.hunks.map(u => u.toJson()));
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.stageLines": null,
      "git.unstageLines": null,
      "git.diff": new GitDiff(files, 0, 0, false).toJson()
    });
    const rows: GitFileRows = new GitFileRows(view);
    const row: HTMLElement = view.find("nol-git-file-group:nth-of-type(3) li:has(.file)");
    const writes = [vi.spyOn(view.state, "stageLinesAsync")];

    GitFileRows.partOf(row, ".expand").click();
    await view.untilAsync(() => !Object.isNull(row.querySelector(".hunk-action")));
    const whole: readonly unknown[] = [GitFileRows.hunkActionOf(row).textContent, GitFileRows.pressedOf(row)];
    const diff: DOMRect = GitFileRows.partOf(row, ".diff").getBoundingClientRect();
    const hunk: DOMRect = GitFileRows.partOf(row, ".hunk").getBoundingClientRect();
    const button: DOMRect = GitFileRows.hunkActionOf(row).getBoundingClientRect();
    const padding: number = parseFloat(getComputedStyle(GitFileRows.hunkActionOf(row)).paddingRight);
    const context: DOMRect = GitFileRows.partOf(row, ".diff > div:nth-child(2)").getBoundingClientRect();
    const line: DOMRect = GitFileRows.partOf(row, "button.line").getBoundingClientRect();
    GitFileRows.partOf(row, "button.line:last-of-type").click();
    GitFileRows.partOf(row, "button.removed-line").click();
    GitFileRows.partOf(row, "button.added-line").click();
    await view.fixture.whenStable();
    const chosen: readonly unknown[] = [GitFileRows.hunkActionOf(row).textContent, GitFileRows.pressedOf(row), GitFileRows.partOf(row, ".removed-line").classList.contains("chosen")];
    await rows.writeAsync(GitFileRows.hunkActionOf(row), writes);
    const cleared: readonly (string | null)[] = GitFileRows.pressedOf(row);
    await rows.writeAsync(GitFileRows.hunkActionOf(row), writes);
    view.find<HTMLElement>("nol-git-file-group:nth-of-type(2) li:has(.file) .expand").click();
    await view.untilAsync(() => view.all(".hunk-action").length === 2);
    const unstage: string | null = view.find("nol-git-file-group:nth-of-type(2) .hunk-action").textContent;
    view.find<HTMLElement>("nol-git-file-group:nth-of-type(2) button.added-line").click();
    await view.fixture.whenStable();
    const unstageLine: string | null = view.find("nol-git-file-group:nth-of-type(2) .hunk-action").textContent;
    await rows.writeAsync(view.find("nol-git-file-group:nth-of-type(2) .hunk-action"), writes);

    expect(whole).toEqual(["Stage hunk", ["false", "false"]]);
    expect(chosen).toEqual(["Stage 1 line", ["true", "false"], true]);
    expect(cleared).toEqual(["false", "false"]);
    expect([unstage, unstageLine]).toEqual(["Unstage hunk", "Unstage 1 line"]);
    expect([view.rem(hunk.right - button.right + padding), view.rem(line.left - context.left), view.rem(line.width - context.width), view.rem(button.top - hunk.top) >= 0,
      view.rem(hunk.bottom - button.bottom) >= 0]).toEqual([0.5, 0, 0, true, true]);
    expect(view.rem(hunk.left - diff.left)).toBeCloseTo(view.rem(context.left - diff.left));
    const folder: string = GitFixtures.folder;
    expect(view.context.callsOf("requestAsync").filter(t => t[0] === "git.stageLines" || t[0] === "git.unstageLines")).toEqual([
      ["git.stageLines", { folder, path: "docs/c.md", lines: [1], hunks: hunksOf("docs/c.md"), basedOn: "f1" }],
      ["git.stageLines", { folder, path: "docs/c.md", lines: [1, 2], hunks: hunksOf("docs/c.md"), basedOn: "f1" }],
      ["git.unstageLines", { folder, path: "src/b.ts", lines: [2], hunks: hunksOf("src/b.ts"), basedOn: "f1" }]
    ]);
  });

  it("sends only the hunks of the file whose lines it stages when another file of the group is open too", async () => {
    const files: readonly DiffFile[] = ["docs/c.md", "src/a.ts"].flatMap(t =>
      GitFixtures.diff(t, new FixtureLine(LineKind.Context, t), new FixtureLine(LineKind.Removed, "b"), new FixtureLine(LineKind.Added, "c")).files);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(files.map(t => GitFixtures.entry(t.path, FileState.Unmodified, FileState.Modified))).toJson(),
      "git.stageLines": null,
      "git.diff": new GitDiff(files, 0, 0, false).toJson()
    });

    for (const expand of view.all("li:has(.file) .expand"))
      expand.click();
    await view.untilAsync(() => view.all(".hunk-action").length === 2);
    view.find(".hunk-action").click();
    await view.untilAsync(() => view.requested("git.stageLines").length === 1);

    expect(view.requested("git.stageLines")).toEqual([
      { folder: GitFixtures.folder, path: "docs/c.md", lines: [1, 2], hunks: files.slice(0, 1).flatMap(t => t.hunks.map(u => u.toJson())), basedOn: "f1" }
    ]);
  });
});
