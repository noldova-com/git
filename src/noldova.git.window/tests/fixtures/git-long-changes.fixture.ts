/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState } from "@noldova/git.protocol";

import { GitFileLayout } from "../../src/app/enums/git-file-layout.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";
import { GitViewFixture } from "./git-view.fixture.ts";

export class GitLongChanges {
  public readonly paths: readonly string[];

  public constructor(count: number) {
    this.paths = Array.from({ length: count }, (_, index) => `f${String(index).padStart(5, "0")}.ts`);
  }

  public get last(): string {
    return this.paths.at(-1) ?? "";
  }

  // Each drawn row's top, in rem.
  public static topsOf(view: GitViewFixture): readonly number[] {
    return view.all(".files > li").map(t => view.rem(t.getBoundingClientRect().top));
  }

  // Renders the changes as a list in a 20rem pane, every row shown.
  public async renderAsync(): Promise<GitViewFixture> {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.stage": null, "git.status": GitFixtures.status(this.paths.map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified))).toJson()
    });
    view.state.fileLayout.set(GitFileLayout.List);
    view.element.style.height = "20rem";
    await view.clickAsync(".more");
    await view.untilAsync(() => view.all(".file").length > 2);

    return view;
  }

  // The position in the list of the row that holds the focus, or -1.
  public focusedIndex(): number {
    return this.paths.indexOf(document.activeElement?.closest(".file")?.querySelector(".path")?.textContent ?? "");
  }
}
