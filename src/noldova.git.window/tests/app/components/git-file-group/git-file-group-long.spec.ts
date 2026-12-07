/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent with tens of thousands of changes", () => {
  const count: number = 25_000;
  const paths: readonly string[] = Array.from({ length: count }, (_, index) => `f${String(index).padStart(5, "0")}.ts`);
  const last: string = paths.at(-1) ?? "";

  const renderAsync = async (): Promise<GitViewFixture> => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.stage": null, "git.status": GitFixtures.status(paths.map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
    });
    view.state.fileLayout.set(GitFileLayout.List);
    view.element.style.height = "20rem";
    await view.clickAsync(".more");
    await view.untilAsync(() => view.all(".file").length > 2);
    return view;
  };

  const topsOf = (view: GitViewFixture): readonly number[] => view.all(".files > li").map(t => view.rem(t.getBoundingClientRect().top));

  it("counts every change, draws only the rows near the screen one row's height apart, and draws and stages the last once scrolled to it", async () => {
    const view: GitViewFixture = await renderAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const first: readonly string[] = rows.paths();
    const tops: readonly number[] = topsOf(view);
    view.element.scrollTop = view.element.scrollHeight;
    await view.untilAsync(() => rows.paths().at(-1) === last);
    const box: DOMRect = view.element.getBoundingClientRect();
    const end: DOMRect | undefined = rows.rowOf(last)?.getBoundingClientRect();
    const ends: readonly number[] = topsOf(view);

    expect([view.texts("nol-section-header .count"), first[0], first.length < 200, rows.paths().length < 200]).toEqual([[String(count)], paths[0], true, true]);
    expect([...new Set(tops.slice(1).map((t, i) => Math.round((t - (tops[i] ?? 0)) * 1000) / 1000))]).toEqual([1.75]);
    expect([...new Set(ends.slice(1).map((t, i) => Math.round((t - (ends[i] ?? 0)) * 1000) / 1000))]).toEqual([1.75]);
    expect([view.rem((end?.bottom ?? Infinity) - box.bottom) <= 0, view.rem((end?.top ?? 0) - box.top) >= 0]).toEqual([true, true]);

    rows.rowOf(last)?.querySelector<HTMLElement>(".move")?.click();
    await view.untilAsync(() => view.requested("git.stage").length > 0);

    expect(view.requested("git.stage")).toEqual([{ folder: GitFixtures.folder, paths: [last], basedOn: "f1" }]);
  });

  it("moves the keyboard focus row after row past the rows first drawn, keeping the focused row on screen", async () => {
    const view: GitViewFixture = await renderAsync();
    const rows: GitFileRows = new GitFileRows(view);
    const drawn: number = rows.paths().length;
    rows.rowOf(paths[0] ?? "")?.querySelector<HTMLElement>(".name")?.focus();
    const reached = (): number => paths.indexOf(document.activeElement?.closest(".file")?.querySelector(".path")?.textContent ?? "");
    for (let step = 0; step < drawn * 6 && reached() <= drawn; step++)
      await userEvent.keyboard("{Tab}");
    const box: DOMRect = view.element.getBoundingClientRect();
    const focused: DOMRect | undefined = document.activeElement?.closest(".file")?.getBoundingClientRect();

    expect(reached()).toBeGreaterThan(drawn);
    expect([view.rem((focused?.top ?? 0) - box.top) >= 0, view.rem((focused?.bottom ?? Infinity) - box.bottom) <= 0]).toEqual([true, true]);
  });
});
