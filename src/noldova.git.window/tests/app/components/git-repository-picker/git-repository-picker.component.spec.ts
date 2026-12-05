/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { FileState, GitRepositoryScan, ScanEnd, type GitStatus } from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitPickerFixture } from "../../../fixtures/git-picker.fixture.ts";

describe("GitRepositoryPickerComponent", () => {
  const statuses: ReadonlyMap<string, GitStatus> = new Map([
    ["/work/group/api", GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified), GitFixtures.entry("b.ts", FileState.Added, FileState.Unmodified)])],
    ["/work/group/web", GitFixtures.status([], null, { branch: "feature/login" })],
    ["/work/site", GitFixtures.status([GitFixtures.entry("index.html", FileState.Unmodified, FileState.Modified)], null, { branch: null })]
  ]);

  it("shows no picker while the roots are scanned, nor once they give one repository or none", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/site/src", "/work/notes"]);
    const whileScanning: HTMLButtonElement | null = picker.button();
    await picker.answerAsync("/work/site/src", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    await picker.answerAsync("/work/notes", new GitRepositoryScan(ScanEnd.Complete, []));
    const one: HTMLButtonElement | null = picker.button();
    picker.roots.set(["/work/notes"]);
    await picker.settleAsync();

    expect([whileScanning, one, picker.button(), picker.element.getBoundingClientRect().height, picker.scans.watched]).toEqual([null, null, null, 0, []]);
  });

  it("shows the shown repository's name, branch and changed files, says them in its label, and watches only that repository", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));

    expect([picker.textOf(".name"), picker.textOf(".branch"), picker.textOf(".changes"), picker.button()?.getAttribute("aria-label"), picker.scans.watched])
      .toEqual(["api", "main", "2 changed files", "Repository api, on main. Choose another", ["git.watch /work/group/api"]]);
  });

  it("lists every repository with its branch and changed files once opened, the shown one checked, and a repository with no changes without a count", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group", "/work/site"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    await picker.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    await picker.openAsync();

    expect(picker.rows()).toEqual([
      "api|main|2 changed files|checked",
      "web|feature/login|unchecked",
      "site|Detached at 0123456|1 changed file|unchecked"
    ]);
    expect(picker.button()?.classList.contains("open")).toBe(true);
  });

  it("shows the chosen repository once a row is chosen, keeps the choice, and watches the new one in place of the old", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    await picker.openAsync();
    picker.items()[1]?.click();
    await picker.settleAsync();

    expect([picker.chosen(), picker.textOf(".name"), picker.textOf(".branch"), picker.textOf(".changes"), picker.items().length, picker.button()?.classList.contains("open")])
      .toEqual(["/work/group/web", "web", "feature/login", null, 0, false]);
    expect(picker.scans.watched).toEqual(["git.watch /work/group/api", "git.unwatch /work/group/api", "git.watch /work/group/web"]);
  });

  it("shows the chosen repository kept from before while the roots are scanned again", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses, "/work/group/web");
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));

    expect(picker.textOf(".name")).toBe("web");
  });

  it("shows no picker while a document in front sets the repository, and shows it again once that document is released", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const release: () => void = GitFolder.follow(signal("/work/group/web"), signal(true));
    await picker.settleAsync();
    const followed: HTMLButtonElement | null = picker.button();
    release();
    await picker.settleAsync();

    expect([followed, picker.textOf(".name"), picker.scans.watched]).toEqual([null, "api", ["git.watch /work/group/api", "git.unwatch /work/group/api", "git.watch /work/group/api"]]);
  });

  it("shows the picker under a document kept while something else is in front, and a choice there releases the hold and shows the chosen repository", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const active: WritableSignal<boolean> = signal(true);
    const release: () => void = GitFolder.follow(signal("/work/site"), active);
    onTestFinished(release);
    await picker.settleAsync();
    const inFront: HTMLButtonElement | null = picker.button();
    active.set(false);
    await picker.settleAsync();
    const kept: string | null = picker.textOf(".name");
    await picker.openAsync();
    const rows: readonly string[] = picker.rows();
    picker.items()[1]?.click();
    await picker.settleAsync();

    expect([inFront, kept, rows]).toEqual([null, "site", ["api|main|2 changed files|unchecked", "web|feature/login|unchecked"]]);
    expect([picker.chosen(), GitFolder.folder(), picker.textOf(".name")]).toEqual(["/work/group/web", "/work/group/web", "web"]);
  });

  it("stops watching once the picker is gone", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    picker.fixture.destroy();
    await picker.settleAsync();

    expect(picker.scans.watched).toEqual(["git.watch /work/group/api", "git.unwatch /work/group/api"]);
  });
});
