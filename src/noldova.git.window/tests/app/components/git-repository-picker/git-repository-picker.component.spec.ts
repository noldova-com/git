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

    expect([picker.textOf(".name"), picker.textOf(".hint"), picker.textOf(".branch"), picker.textOf(".changes"), picker.button()?.getAttribute("aria-label"), picker.scans.watched])
      .toEqual(["api", null, "main", "2 changed files", "Repository api, on main. Choose another", ["git.watch /work/group/api"]]);
  });

  it("adds the last two folders of its path after the branch on the button and in its label when names repeat", async () => {
    const twins: ReadonlyMap<string, GitStatus> = new Map([
      ["/work/agents/ai/context", GitFixtures.status()],
      ["/work/agents/ai/review", GitFixtures.status([], null, { branch: "review/19" })],
      ["/work/context/context", GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)])]
    ]);
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/agents/ai", "/work/context/context"], twins);
    await picker.answerAsync("/work/agents/ai", new GitRepositoryScan(ScanEnd.Complete, ["/work/agents/ai/context", "/work/agents/ai/review"]));
    await picker.answerAsync("/work/context/context", new GitRepositoryScan(ScanEnd.Repository, ["/work/context/context"]));

    expect([picker.textOf(".name"), picker.textOf(".hint"), picker.textOf(".branch"), picker.button()?.getAttribute("aria-label")])
      .toEqual(["context", "ai/context", "main", "Repository context in ai/context, on main. Choose another"]);
  });

  it("lists every repository with its branch and changed files once opened, the shown one checked, and a repository with no changes without a count", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group", "/work/site"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    await picker.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    await picker.openAsync();

    expect(picker.rows()).toEqual([
      "api|main|/work/group/api|2 changed files|checked",
      "web|feature/login|/work/group/web|unchecked",
      "site|Detached at 0123456|/work/site|1 changed file|unchecked"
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

  it("shows no picker while a document from another repository is in front, and shows it again once that document is released", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const release: () => void = GitFolder.follow(signal("/work/site"), signal(true));
    await picker.settleAsync();
    const followed: HTMLButtonElement | null = picker.button();
    release();
    await picker.settleAsync();

    expect([followed, picker.textOf(".name"), picker.scans.watched]).toEqual([null, "api", ["git.watch /work/group/api", "git.unwatch /work/group/api", "git.watch /work/group/api"]]);
  });

  it("stays in place, naming the diff's repository and keeping it while the next one opens, while the first diff of one of its repositories opens and another replaces it", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const below: HTMLElement = document.createElement("div");
    below.style.height = "10rem";
    picker.element.after(below);
    onTestFinished(() => below.remove());
    const seen: string[] = [];
    const recordAsync = async (): Promise<void> => {
      await picker.settleAsync();
      seen.push(`${picker.textOf(".name")}|${below.getBoundingClientRect().top - picker.element.getBoundingClientRect().top}`);
    };
    await recordAsync();
    GitFolder.expectDocument();
    await recordAsync();
    const releaseFirst: () => void = GitFolder.follow(signal("/work/group/web"), signal(true));
    await recordAsync();
    GitFolder.expectDocument();
    releaseFirst();
    await recordAsync();
    onTestFinished(GitFolder.follow(signal("/work/group/web"), signal(true)));
    await recordAsync();
    const top: string = seen[0]?.split("|")[1] ?? "";

    expect(Number(top)).toBeGreaterThan(0);
    expect(seen).toEqual([`api|${top}`, `api|${top}`, `web|${top}`, `web|${top}`, `web|${top}`]);
  });

  it("follows a choice made after an open that brought no document", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    GitFolder.expectDocument();
    await picker.settleAsync();
    const opening: string | null = picker.textOf(".name");
    await picker.openAsync();
    picker.items()[1]?.click();
    await picker.settleAsync();

    expect([opening, GitFolder.isOpening(), picker.textOf(".name"), GitFolder.folder()]).toEqual(["api", false, "web", "/work/group/web"]);
  });

  it("shows the chosen repository in place of the diff in front, and follows that diff again once it comes back to the front", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const active: WritableSignal<boolean> = signal(true);
    onTestFinished(GitFolder.follow(signal("/work/group/web"), active));
    await picker.settleAsync();
    const followed: string | null = picker.textOf(".name");
    await picker.openAsync();
    picker.items()[0]?.click();
    await picker.settleAsync();
    const chosen: readonly (string | null)[] = [picker.textOf(".name"), GitFolder.folder()];
    active.set(false);
    await picker.settleAsync();
    active.set(true);
    await picker.settleAsync();

    expect([followed, chosen, picker.textOf(".name"), GitFolder.folder()]).toEqual(["web", ["api", "/work/group/api"], "web", "/work/group/web"]);
  });

  it("stays hidden, taking no height, while a document from another repository gives way to the next one the person opened", async () => {
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    const releaseFirst: () => void = GitFolder.follow(signal("/work/site"), signal(true));
    await picker.settleAsync();
    const seen: string[] = [];
    const record = (): void => {
      seen.push(`${picker.button() !== null}|${picker.element.getBoundingClientRect().height}`);
    };
    record();
    GitFolder.expectDocument();
    await picker.settleAsync();
    record();
    releaseFirst();
    await picker.settleAsync();
    record();
    onTestFinished(GitFolder.follow(signal("/work/site"), signal(true)));
    await picker.settleAsync();
    record();

    expect(seen).toEqual(["false|0", "false|0", "false|0", "false|0"]);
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

    expect([inFront, kept, rows]).toEqual([null, "site", ["api|main|/work/group/api|2 changed files|unchecked", "web|feature/login|/work/group/web|unchecked"]]);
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
