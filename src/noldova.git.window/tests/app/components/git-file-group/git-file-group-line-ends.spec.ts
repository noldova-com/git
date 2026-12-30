/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode, FileState, GitJournal, LineCounts, StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent with changed line ends", () => {
  const only: LineCounts = new LineCounts(0, 0, undefined, true);
  const ended = (path: string): StatusEntry => GitFixtures.entry(path, FileState.Unmodified, FileState.Modified, only);
  const five: readonly StatusEntry[] = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"].map(ended);
  const others: readonly StatusEntry[] = [
    GitFixtures.entry("besides.ts", FileState.Unmodified, FileState.Modified, new LineCounts(1, 1, undefined, true)),
    GitFixtures.entry("staged.ts", FileState.Modified, FileState.Unmodified, only),
    new StatusEntry("run.sh", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, new LineCounts(0, 0), undefined, null, true)
  ];
  const dialogText = (): string => [".nol-dialog-title", ".text", ".discard"].map(t => document.querySelector(`nol-git-discard-dialog ${t}`)?.textContent?.trim() ?? "").join("|");

  it("marks a row whose only change is its line ends, byte order mark or executable bit in the place of its counts", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([...five.slice(0, 1), ...others]).toJson() });

    expect(view.all(".file .name").map(t => [...t.querySelectorAll(".path, .counts")].map(u => u.textContent).join(" "))).toEqual([
      "staged.ts line ends", "a.ts line ends", "besides.ts +1\u22121", "run.sh executable bit"
    ]);
    expect(view.all(".line-ends")).toEqual([]);
  });

  it("says once from five such files on what they are, with both actions inside the group at its narrowest and its widest", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, AppearanceFixture.modes[0]);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([...five, ...others]).toJson() });
    const group: HTMLElement = view.find("nol-git-file-group:nth-of-type(2)");
    const isInside = (width: string): readonly boolean[] => {
      group.style.width = width;
      const box: DOMRect = group.getBoundingClientRect();
      return [".line-ends-text", ".restore-line-ends", ".stage-line-ends"].map(t => {
        const part: HTMLElement = GitFileRows.partOf(group, t);
        const inner: DOMRect = part.getBoundingClientRect();
        return inner.left >= box.left && inner.right <= box.right && part.scrollWidth <= part.offsetWidth;
      });
    };

    expect(view.texts(".line-ends-text, .line-ends button")).toEqual(["Only the line ends changed in five files.", "Restore", "Stage"]);
    expect([isInside("14rem"), isInside("40rem")]).toEqual([[true, true, true], [true, true, true]]);
  });

  it("stages only those files", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null, "git.status": GitFixtures.status([...five, ...others]).toJson() });
    await new GitFileRows(view).clickInGroupAsync(2, ".stage-line-ends", [vi.spyOn(view.state, "stageAsync")]);

    expect(view.requested("git.stage")).toEqual([{ folder: GitFixtures.folder, paths: five.map(t => t.path), basedOn: "f1", progress: expect.any(String) }]);
  });

  it("restores only those files after asking, asks again with the new count when the status moved meanwhile, and changes nothing on Cancel or once none is left", async () => {
    let shown: readonly StatusEntry[] = [...five, ...others];
    let fingerprint: string = "f1";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.journal": new GitJournal([], true).toJson(), "git.status": () => GitFixtures.status(shown, null, { fingerprint }).toJson(),
      "git.discard": () => JSON.stringify(view.requested("git.discard").at(-1)).includes(`"basedOn":"${fingerprint}"`) ? null : GitFixtures.failure(FailureCode.Stale)
    });
    const rows: GitFileRows = new GitFileRows(view);
    const writes = [vi.spyOn(view.state, "discardAsync")];
    const askAsync = async (): Promise<string> => {
      await view.untilAsync(() => dialogText() !== "||");
      return dialogText();
    };
    const moveAsync = async (entries: readonly StatusEntry[], next: string): Promise<void> => {
      shown = entries;
      fingerprint = next;
      await view.state.refreshAsync();
    };

    view.find(".restore-line-ends").click();
    const first: string = await askAsync();
    await rows.answerDiscardAsync(".cancel", writes);
    const cancelled: number = view.requested("git.discard").length;
    view.find(".restore-line-ends").click();
    await askAsync();
    await moveAsync([...five, ended("f.ts"), ...others], "f2");
    await rows.answerDiscardAsync(".discard", writes);
    const again: string = await askAsync();
    await rows.answerDiscardAsync(".discard", writes);
    view.find(".restore-line-ends").click();
    await askAsync();
    await moveAsync(others, "f3");
    await rows.answerDiscardAsync(".discard", writes);

    expect([first, again, cancelled]).toEqual([
      "Restore line ends?|The line ends of five files in the working folder go back to what is staged. Nothing else changed in them. A checkpoint is kept, so you can undo it.|Restore",
      "Restore line ends?|The line ends of six files in the working folder go back to what is staged. Nothing else changed in them. A checkpoint is kept, so you can undo it.|Restore", 0
    ]);
    const paths: readonly string[] = five.map(t => t.path);
    expect(view.requested("git.discard")).toEqual([["f1", paths], ["f2", [...paths, "f.ts"]], ["f2", [...paths, "f.ts"]]]
      .map(([basedOn, files]) => ({ folder: GitFixtures.folder, paths: files, basedOn })));
    expect(document.querySelector("nol-git-discard-dialog")).toBeNull();
  });
});
