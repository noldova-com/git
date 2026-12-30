/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import {
  ConflictKind, FailureCode, FileState, GitCode, GitCommitMessage, GitCommitSigning, GitOperation, type GitStatus, OperationKind, SigningFormat,
  StatusUpstream
} from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";

import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitCommitCardComponent", () => {
  const typeAsync = async (view: GitViewFixture, text: string): Promise<void> => {
    const field: HTMLTextAreaElement = view.find<HTMLTextAreaElement>(".field");
    field.value = text;
    field.dispatchEvent(new Event("input"));
    await view.fixture.whenStable();
  };

  const fieldOf = (view: GitViewFixture): string | undefined => view.element.querySelector<HTMLTextAreaElement>(".field")?.value;

  const commit = (view: GitViewFixture): HTMLButtonElement => view.find<HTMLButtonElement>(".commit");

  it("commits the staged files with the typed message once there is one, then empties the field", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.commit": null,
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified), GitFixtures.entry("b.ts", FileState.Added, FileState.Unmodified)]).toJson()
    });

    const before: readonly unknown[] = [view.find<HTMLTextAreaElement>(".field").placeholder, view.texts(".commit .nol-button-label")[0] ?? "", commit(view).disabled];
    await typeAsync(view, "   ");
    const blank: boolean = commit(view).disabled;
    await typeAsync(view, "  Fix the view  ");
    const commits = vi.spyOn(view.state, "commitAsync");
    commit(view).click();
    await commits.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect([before, blank, view.find<HTMLTextAreaElement>(".field").value]).toEqual([["Message", "Commit 2 files", true], true, ""]);
    expect(view.requested("git.commit")).toEqual([{ folder: GitFixtures.folder, message: "Fix the view", basedOn: "f1" }]);
    expect(view.all(".hint")).toHaveLength(0);
  });

  it("names the repository a commit goes to, for the eye and on both buttons, once the view knows another one, with the folder above it for two of one name", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)).toJson()
    });
    const named = (): readonly unknown[] => [view.texts("nol-git-commit-card .repository"), [".commit", ".commit-push"].map(t => {
      const id: string | null = view.find(t).getAttribute("aria-describedby");
      return Object.isNull(id) ? null : document.getElementById(id)?.textContent?.trim() ?? "missing";
    })];
    document.body.append(view.element);
    const alone: readonly unknown[] = named();
    view.folder.set("/work/site");
    await view.untilAsync(() => view.texts("nol-git-commit-card .repository").includes("Commits to site"));
    const other: readonly unknown[] = named();
    view.folder.set("/home/site");
    await view.untilAsync(() => view.texts("nol-git-commit-card .repository").includes("Commits to home/site"));

    expect([alone, other, named()]).toEqual([[[], [null, null]], [["Commits to site"], ["Commits to site", "Commits to site"]],
      [["Commits to home/site"], ["Commits to home/site", "Commits to home/site"]]]);
  });

  it.each(AppearanceFixture.modes.flatMap(t => [[t, "narrowest", "var(--nol-dock-min-size)"], [t, "usual", "20rem"]] as const))("shows the repository's name at the end of the message heading's line, a long one cut short, and moves nothing as it comes and goes, in %s mode at the %s width", async (mode, size, width) => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)).toJson()
    });
    document.body.append(view.element);
    view.element.style.width = width;
    const card = "nol-git-commit-card";
    const boxOf = (selector: string): DOMRect => view.find(`${card} ${selector}`).getBoundingClientRect();
    const places = (): readonly unknown[] => [".heading", ".field", ".amend-row", ".actions", ".commit", ".commit-push"].map(t => {
      const box: DOMRect = boxOf(t);
      return [t, box.left, box.top, box.width, box.height];
    });
    const shootAsync = async (name: string): Promise<string> =>
      page.screenshot({ element: view.find(card), path: `../../../../../../_build/window/screenshots/git-commit-card-repository-${name}-${size}-${mode}.png` });
    const alone: readonly unknown[] = places();
    const label: number = boxOf(".heading-text").height;
    await shootAsync("none");
    const long = "a-repository-whose-name-runs-on-well-past-the-width-of-the-whole-view";
    const drawn: unknown[] = [];
    for (const name of ["site", long]) {
      view.folder.set(`/work/${name}`);
      await view.untilAsync(() => view.texts(`${card} .repository`).includes(`Commits to ${name}`));
      const line: DOMRect = boxOf(".repository");
      drawn.push([places(), view.rem(line.right - boxOf(".field").right), line.left - boxOf(".heading-text").right >= 0, boxOf(".heading-text").height,
        view.find(`${card} .repository`).scrollWidth > view.find(`${card} .repository`).clientWidth]);
      await shootAsync(name === long ? "long" : "short");
    }

    expect(drawn).toEqual([[alone, 0, true, label, false], [alone, 0, true, label, true]]);
  });

  it("amends the last commit with its whole message in the field, needing nothing staged, then turns amending off", async () => {
    const head = "0123456789abcdef0123456789abcdef01234567";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.amend": null, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false)).toJson(),
      "git.commitMessage": new GitCommitMessage(head, "Fix the view\n\nWhy it changed.").toJson()
    });
    const box: HTMLInputElement = view.find<HTMLInputElement>(".amend input");
    expect([box.disabled, box.checked, commit(view).disabled]).toEqual([false, false, true]);

    box.click();
    await view.untilAsync(() => view.find<HTMLTextAreaElement>(".field").value.length > 0);
    expect([view.find<HTMLTextAreaElement>(".field").value, view.texts(".commit .nol-button-label")[0], commit(view).disabled, view.all(".commit-push").length])
      .toEqual(["Fix the view\n\nWhy it changed.", "Amend commit", false, 0]);
    const commits = vi.spyOn(view.state, "commitAsync");
    commit(view).click();
    await commits.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect(view.requested("git.amend")).toEqual([{ folder: GitFixtures.folder, message: "Fix the view\n\nWhy it changed.", basedOn: "f1" }]);
    expect([view.find<HTMLTextAreaElement>(".field").value, view.find<HTMLInputElement>(".amend input").checked, view.texts(".commit .nol-button-label")[0]]).toEqual(["", false, "Commit"]);
  });

  it("turns amending off once the branch has another last commit or this one is pushed, taking its message out of the field but keeping an edited one", async () => {
    const [first, second] = ["1".repeat(40), "2".repeat(40)] as const;
    let status: JsonValue = GitFixtures.status([], null, { head: first }).toJson();
    let read: JsonValue = new GitCommitMessage(first, "First").toJson();
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status, "git.commitMessage": () => read });
    const amendThenShowAsync = async (typed: string | null, next: JsonValue): Promise<readonly unknown[]> => {
      await view.state.setAmendingAsync(true);
      await view.fixture.whenStable();
      const amended: string | undefined = fieldOf(view);
      if (!Object.isNull(typed))
        await typeAsync(view, typed);
      status = next;
      await view.state.refreshAsync();
      await view.fixture.whenStable();
      return [amended, fieldOf(view), view.find<HTMLInputElement>(".amend input").checked, view.texts(".commit .nol-button-label")[0]];
    };

    const same: readonly unknown[] = await amendThenShowAsync(null, GitFixtures.status([], null, { head: first, branch: "other", fingerprint: "f2" }).toJson());
    const moved: readonly unknown[] = await amendThenShowAsync(null, GitFixtures.status([], null, { head: second }).toJson());
    read = new GitCommitMessage(second, "Second").toJson();
    const pushed: readonly unknown[] = await amendThenShowAsync("Second, edited", GitFixtures.status([], new StatusUpstream("origin/main", 0, 0, false), { head: second }).toJson());

    expect([same, moved, pushed]).toEqual([["First", "First", true, "Amend commit"], ["First", "", false, "Commit"], ["Second", "Second, edited", false, "Commit"]]);
  });

  it("offers no amend once the last commit is on the upstream", async () => {
    const pushed: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 0, 0, false)).toJson()
    });
    expect([pushed.find<HTMLInputElement>(".amend input").disabled, pushed.find(".amend").title]).toEqual([true, "The last commit is already pushed, or there is none, so it can't be amended"]);
  });

  it.each<[string, (view: GitViewFixture, answer: (status: JsonValue | Error) => void) => Promise<GitViewFixture>]>([
    ["another repository was shown", async view => {
      view.folder.set("/work/other");
      await Wait.until(() => fieldOf(view) === "");
      view.folder.set(GitFixtures.folder);
      return view;
    }],
    ["the app gave no folder for a moment", async view => {
      view.folder.set(null);
      await view.waitForAsync(".empty-icon");
      view.folder.set(GitFixtures.folder);
      return view;
    }],
    ["the folder couldn't be read for a moment", async (view, answer) => {
      answer(GitFixtures.failure(FailureCode.Git, GitCode.FolderUnreadable));
      await view.state.refreshAsync();
      await view.waitForAsync(".empty-icon");
      answer(GitFixtures.status().toJson());
      await view.state.refreshAsync();
      return view;
    }],
    ["the window started again", async view => {
      view.fixture.destroy();
      return view.openAgainAsync();
    }]
  ])("shows a typed message again after %s, and amends nothing with it by itself", async (_name, leaveAsync) => {
    let status: JsonValue | Error = GitFixtures.status().toJson();
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status });
    await typeAsync(view, "Say what the site is\n\nIn two parts.");

    const shown: GitViewFixture = await leaveAsync(view, t => {
      status = t;
    });
    await Wait.until(() => (fieldOf(shown) ?? "").length > 0);

    expect([fieldOf(shown), shown.state.amending()]).toEqual(["Say what the site is\n\nIn two parts.", false]);
  });

  it("turns amending off when another repository is shown", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { head: null }).toJson() });
    await view.state.setAmendingAsync(true);

    view.folder.set("/work/other");
    await Wait.until(() => !view.state.amending());

    expect(view.state.amending()).toBe(false);
  });

  it("empties the field of the last commit's message when amending is turned off, but keeps a message the person typed before or changed since", async () => {
    const head = "0123456789abcdef0123456789abcdef01234567";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(),
      "git.commitMessage": new GitCommitMessage(head, "Start").toJson()
    });
    view.find<HTMLInputElement>(".amend input").click();
    await view.untilAsync(() => view.find<HTMLTextAreaElement>(".field").value === "Start");
    view.find<HTMLInputElement>(".amend input").click();
    await view.untilAsync(() => view.find<HTMLTextAreaElement>(".field").value === "");
    const off: readonly unknown[] = [view.state.amending(), view.texts(".commit .nol-button-label")[0]];
    const switchTwiceAsync = async (between: string | null): Promise<string | undefined> => {
      await view.state.setAmendingAsync(true);
      await view.fixture.whenStable();
      if (!Object.isNull(between))
        await typeAsync(view, between);
      await view.state.setAmendingAsync(false);
      await view.fixture.whenStable();
      return fieldOf(view);
    };
    const changed: string | undefined = await switchTwiceAsync("Start the site");
    await typeAsync(view, "Fix the view");

    expect([off, changed, await switchTwiceAsync(null)]).toEqual([[false, "Commit"], "Start the site", "Fix the view"]);
  });

  it("commits and then pushes on Commit and push", async () => {
    const staged = [GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)];
    const head = "89abcdef0123456789abcdef0123456789abcdef";
    let status = GitFixtures.status(staged, new StatusUpstream("origin/main", 0, 0, false));
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.push": null, "git.status": () => status.toJson(),
      "git.commit": () => {
        status = GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false), { head, fingerprint: "f2" });
        return head;
      }
    });
    await typeAsync(view, "Fix the view");
    const writes = vi.spyOn(view.state, "commitAndPushAsync");
    expect(view.texts(".actions .nol-button-label")).toEqual(["Commit and push", "Commit 1 file"]);
    view.find<HTMLButtonElement>(".commit-push").click();
    await writes.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect([view.requested("git.commit"), view.requested("git.push")]).toEqual([
      [{ folder: GitFixtures.folder, message: "Fix the view", basedOn: "f1" }], [{ folder: GitFixtures.folder, basedOn: "f2" }]
    ]);
  });

  it("offers no Commit and push on a branch with no upstream", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)]).toJson() });

    expect([view.all(".commit-push").length, view.texts(".actions .nol-button-label")]).toEqual([0, ["Commit 1 file"]]);
  });

  it("pushes nothing when Commit and push's commit fails", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.commit": GitFixtures.lost("no commit"), "git.push": null,
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], new StatusUpstream("origin/main", 0, 0, false)).toJson()
    });

    await typeAsync(view, "Fix the view");
    const writes = vi.spyOn(view.state, "commitAndPushAsync");
    view.find<HTMLButtonElement>(".commit-push").click();
    await writes.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect([view.requested("git.commit").length, view.requested("git.push")]).toEqual([1, []]);
  });

  it("names a single staged file", async () => {
    const one: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)]).toJson() });

    expect(one.texts(".commit .nol-button-label")).toEqual(["Commit 1 file"]);
  });

  it("offers no commit and names Commit alone when nothing is staged", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)]).toJson() });
    await typeAsync(view, "Fix");

    expect([view.texts(".commit .nol-button-label")[0], commit(view).disabled]).toEqual(["Commit", true]);
  });

  it("holds the merge until its conflicts are staged, then commits it with git's message", async () => {
    const operation: GitOperation = new GitOperation(OperationKind.Merge, "main", "Merge branch 'main' into dev");
    const conflicted = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)], null, { operation });
    let status = conflicted;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.commit": null, "git.status": () => status.toJson() });

    const held: readonly unknown[] = [
      view.find<HTMLTextAreaElement>(".field").placeholder, view.texts(".commit .nol-button-label")[0] ?? "", commit(view).disabled, view.texts(".hint")
    ];
    status = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { operation, fingerprint: "f2" });
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await GitFixtures.untilAsync(() => view.state.status()?.fingerprint === "f2");
    await view.fixture.whenStable();
    const staged: boolean = commit(view).disabled;
    commit(view).click();

    expect(staged).toBe(false);
    expect(held).toEqual(["Merge branch 'main' into dev", "Commit the merge", true, ["Resolve the one conflicted file to commit the merge."]]);
    expect(view.requested("git.commit")).toEqual([{ folder: GitFixtures.folder, message: "Merge branch 'main' into dev", basedOn: "f2" }]);
  });

  it("commits a merge resolved to the branch's own content, with nothing staged", async () => {
    const operation: GitOperation = new GitOperation(OperationKind.Merge, "main", "Merge branch 'main' into dev");
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.commit": null, "git.status": GitFixtures.status([], null, { operation, fingerprint: "f1" }).toJson()
    });
    expect([commit(view).disabled, view.all(".hint").length]).toEqual([false, 0]);

    commit(view).click();

    expect(view.requested("git.commit")).toEqual([{ folder: GitFixtures.folder, message: "Merge branch 'main' into dev", basedOn: "f1" }]);
  });

  it.each([
    [OperationKind.CherryPick, "Nothing is staged to commit. Skip this commit, or stage a change."],
    [OperationKind.Revert, "Nothing is staged to commit. Skip this commit, or stage a change."],
    [OperationKind.Rebase, "Nothing is staged to commit. Continue the rebase instead."]
  ])("offers no commit of a %s with nothing staged, which git would refuse, and says what ends it, until a change is staged", async (kind, hint) => {
    const operation: GitOperation = new GitOperation(kind, "c".repeat(40), "Pick it");
    let status: GitStatus = GitFixtures.status([], null, { operation });
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status.toJson() });
    const emptied: readonly unknown[] = [commit(view).disabled, view.texts(".hint")];

    status = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { operation, fingerprint: "f2" });
    await view.state.refreshAsync();
    await view.fixture.whenStable();

    expect([emptied, commit(view).disabled, view.all(".hint").length]).toEqual([[true, [hint]], false, 0]);
  });

  it("asks for a message when git's merge gives none", async () => {
    const operation: GitOperation = new GitOperation(OperationKind.Revert, null, null);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null, { operation }).toJson()
    });

    expect([view.find<HTMLTextAreaElement>(".field").placeholder, commit(view).disabled]).toEqual(["Message", true]);
  });

  it("offers Suggest, not built yet, beside the message's heading only while the app turns"
    + " AI features on, its text ending the content padding inside the panel", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => AppearanceFixture.reset());
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    view.element.style.width = "25rem";
    const off: readonly number[] = [view.all(".suggest").length, view.all(".heading > *").length];
    GitViewOptions.showsAiFeatures.set(true);
    onTestFinished(() => GitViewOptions.showsAiFeatures.set(false));
    await view.untilAsync(() => view.all(".suggest").length === 1);
    const suggest: HTMLButtonElement = view.find<HTMLButtonElement>(".suggest");

    expect([off, view.texts(".suggest"), suggest.disabled, suggest.title]).toEqual([[0, 1], ["stars_2Suggest"], true, "Not built yet"]);
    expect(RightEdge.missesOf(view.element, RightEdge.insideOf(view.element, RightEdge.contentInset()), [".suggest"])).toEqual([]);
    await page.screenshot({ element: view.element, path: "../../../../../../_build/window/screenshots/git-commit-card-suggest.png" });
    await KitIcon.expectNeutralAsync(view.element, ".suggest .material-symbols-rounded");
  });
  it.each([
    [SigningFormat.Ssh, "Signed with SSH key"],
    [SigningFormat.OpenPgp, "Signed with a GPG key"],
    [SigningFormat.X509, "Signed with an X.509 certificate"]
  ])("notes after the amend box, outside its label, that a new commit will be signed in the %s format", async (format, note) => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commitSigning": new GitCommitSigning(true, format).toJson()
    });
    await view.untilAsync(() => view.all(".signing").length === 1);
    const signing: HTMLElement = view.find<HTMLElement>(".signing");
    const box: HTMLInputElement = view.find<HTMLInputElement>(".amend input");
    signing.click();
    await view.fixture.whenStable();

    expect([view.texts(".signing"), signing.closest("label"), signing.previousElementSibling?.className, box.checked]).toEqual([[note], null, "amend", false]);
    expect(view.requested("git.commitSigning")).toEqual([{ folder: GitFixtures.folder }]);
  });

  it("notes nothing when the repository doesn't sign, and reads how it signs again with each refresh", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    await GitFixtures.untilAsync(() => !Object.isNull(view.state.commitSigning()));
    await view.state.refreshAsync();
    await GitFixtures.untilAsync(() => view.requested("git.commitSigning").length === 2);
    await view.fixture.whenStable();

    expect([view.all(".signing").length, view.uncountedReads(), view.requested("git.commitSigning").length]).toEqual([0, 2, 2]);
  });

  it("notes nothing when the repository signs in a format git doesn't know", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commitSigning": new GitCommitSigning(true, null).toJson()
    });
    await GitFixtures.untilAsync(() => !Object.isNull(view.state.commitSigning()));
    await view.fixture.whenStable();

    expect(view.all(".signing")).toHaveLength(0);
  });

  it("notes nothing and logs why when it can't read how commits are signed", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commitSigning": GitFixtures.lost("unreadable")
    });
    await (view.context.callsOf("log").length === 1 ? Promise.resolve() : GitFixtures.loggedAsync(view.context, 1));
    await view.fixture.whenStable();

    expect([view.all(".signing").length, view.context.callsOf("log")]).toEqual([0, [["The Git view couldn't read how commits are signed: unreadable"]]]);
  });
});
