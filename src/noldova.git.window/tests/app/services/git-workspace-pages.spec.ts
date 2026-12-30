/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler } from "@angular/core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import type { GitWorkspace } from "../../../src/app/models/git-workspace.ts";
import { GitRecentRepositories } from "../../../src/app/services/git-recent-repositories.ts";
import { GitWorkspacePages } from "../../../src/app/services/git-workspace-pages.ts";
import { GitWorkspaces } from "../../../src/app/services/git-workspaces.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

class RecordedErrors extends ErrorHandler {
  public readonly handled: unknown[] = [];

  public override handleError(error: unknown): void {
    this.handled.push(error);
  }
}

describe("GitWorkspacePages", () => {
  const fresh = (): void => {
    localStorage.clear();
    GitWorkspaces.restore();
    GitRecentRepositories.restore();
    onTestFinished(() => {
      localStorage.clear();
      GitWorkspaces.restore();
      GitRecentRepositories.restore();
    });
  };

  it("opens a workspace's page as its own tab, named for it", () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const workspace: GitWorkspace = GitWorkspaces.create("Websites");

    GitWorkspacePages.open(context, workspace.id);

    expect(context.callsOf("openDocument")).toEqual([["git.workspace", workspace.id, "Websites"]]);
  });

  it("opens the open repositories' page for no workspace, and for one that's gone", () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const workspace: GitWorkspace = GitWorkspaces.create("Websites");
    GitWorkspaces.remove(workspace.id);

    GitWorkspacePages.open(context, null);
    GitWorkspacePages.open(context, workspace.id);

    expect(context.callsOf("openDocument")).toEqual([["git.workspace", "open", "Dashboard"], ["git.workspace", "open", "Dashboard"]]);
  });

  it("opens a repository's history named for its folder, leaving the repositories opened lately as they were until the history reads it", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerOpenDocuments(context);
    GitRecentRepositories.remember("/work/site");
    GitRecentRepositories.remember("/work/api");

    await GitWorkspacePages.openRepositoryAsync(context, "/work/site");

    expect([context.callsOf("openDocument"), GitRecentRepositories.recent().slice(0, 2)]).toEqual([[["git.history", "/work/site", "Git: site", { imageGlyph: "account_tree" }]], ["/work/api", "/work/site"]]);
  });

  it("opens one tab per repository whatever the folder's separators, trailing separators or, where the system ignores it, letter case", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerOpenDocuments(context);
    const ignoresCase: boolean = /Windows|Macintosh/u.test(navigator.userAgent);

    await Promise.all(["C:\\Work\\Site", "C:/Work/Site/", "C:\\Work\\Site\\\\", "c:\\work\\site"].map(t => GitWorkspacePages.openRepositoryAsync(context, t)));
    await GitWorkspacePages.openRepositoryAsync(context, "/work/api/");
    await GitWorkspacePages.openRepositoryAsync(context, "D:\\");
    await GitWorkspacePages.openRepositoryAsync(context, "//");

    expect(context.callsOf("openDocument")).toEqual([
      ["git.history", "C:\\Work\\Site", "Git: Site", { imageGlyph: "account_tree" }],
      ["git.history", "C:\\Work\\Site", "Git: Site", { imageGlyph: "account_tree" }],
      ["git.history", "C:\\Work\\Site", "Git: Site", { imageGlyph: "account_tree" }],
      ignoresCase ? ["git.history", "C:\\Work\\Site", "Git: Site", { imageGlyph: "account_tree" }] : ["git.history", "c:\\work\\site", "Git: site", { imageGlyph: "account_tree" }],
      ["git.history", "/work/api", "Git: api", { imageGlyph: "account_tree" }],
      ["git.history", "D:\\", "Git: D:", { imageGlyph: "account_tree" }],
      ["git.history", "/", "Git: History", { imageGlyph: "account_tree" }]
    ]);
  });

  it("passes on a failure to list the open tabs, and still opens the next folder, trimmed, when they can't be listed", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let listed: number = 0;
    context.answer("listOpenDocumentsAsync", async () => {
      listed++;
      if (listed === 1)
        throw new Error("The part deactivated.");
      return null;
    });

    await expect(GitWorkspacePages.openRepositoryAsync(context, "/work/site")).rejects.toThrow("The part deactivated.");
    await GitWorkspacePages.openRepositoryAsync(context, "/work/site/");

    expect(context.callsOf("openDocument")).toEqual([["git.history", "/work/site", "Git: site", { imageGlyph: "account_tree" }]]);
  });

  it("hands a failed open from a page's click to the page's error handler, and opens nothing", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const failure: Error = new Error("The part deactivated.");
    context.answer("listOpenDocumentsAsync", async () => {
      throw failure;
    });
    const errors: RecordedErrors = new RecordedErrors();

    GitWorkspacePages.openRepository(context, "/work/site", errors);
    await Wait.until(() => errors.handled.length === 1);

    expect([errors.handled, context.callsOf("openDocument")]).toEqual([[failure], []]);
  });

  it("adds the parent folder's name to two open tabs of one name, and takes it off the last one once the other closes", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let open: readonly string[] = ["/work/api"];
    context.answer("listOpenDocumentsAsync", async () => open);
    context.answer("openDocument", (_, instance) => {
      open = [...new Set([...open, instance])];
    });
    GitWorkspacePages.followClosed(context);

    await GitWorkspacePages.openRepositoryAsync(context, "/work/shop");
    const alone: number = context.callsOf("updateDocument").length;
    await GitWorkspacePages.openRepositoryAsync(context, "/home/shop");
    const together: number = context.callsOf("updateDocument").length;
    open = ["/work/api", "/home/shop"];
    context.raiseDocumentClosed("git.history", "/work/shop");
    await Wait.until(() => context.callsOf("updateDocument").length === together + 2);

    expect([alone, together, context.callsOf("openDocument"), context.callsOf("updateDocument")]).toEqual([1, 3, [
      ["git.history", "/work/shop", "Git: shop", { imageGlyph: "account_tree" }],
      ["git.history", "/home/shop", "Git: shop (home)", { imageGlyph: "account_tree" }]
    ], [
      ["git.history", "/work/api", { title: "Git: api" }],
      ["git.history", "/work/api", { title: "Git: api" }],
      ["git.history", "/work/shop", { title: "Git: shop (work)" }],
      ["git.history", "/work/api", { title: "Git: api" }],
      ["git.history", "/home/shop", { title: "Git: shop" }]
    ]]);
  });

  it.each([
    [["/archive/shop (work)", "/work/shop", "/home/shop"]],
    [["/work/shop", "/home/shop", "/archive/shop (work)"]]
  ])("keeps every title its own beside a folder whose own name reads as one with a place, opened in the order %j, and shortens the places once it closes", async folders => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const titles: Map<string, string | undefined> = new Map();
    context.answer("listOpenDocumentsAsync", async () => [...titles.keys()]);
    context.answer("openDocument", (_, instance, title) => {
      titles.set(instance, title);
    });
    context.answer("updateDocument", (_, instance, update) => {
      titles.set(instance, update.title);
    });
    GitWorkspacePages.followClosed(context);

    for (const folder of folders)
      await GitWorkspacePages.openRepositoryAsync(context, folder);
    const together: readonly (string | undefined)[] = folders.map(t => titles.get(t));
    titles.delete("/archive/shop (work)");
    context.raiseDocumentClosed("git.history", "/archive/shop (work)");
    await Wait.until(() => titles.get("/home/shop") === "Git: shop (home)");

    const expected: ReadonlyMap<string, string> = new Map([["/archive/shop (work)", "Git: shop (work)"], ["/work/shop", "Git: shop (/work)"], ["/home/shop", "Git: shop (/home)"]]);
    expect([together, [...titles].sort()]).toEqual([folders.map(t => expected.get(t)), [["/home/shop", "Git: shop (home)"], ["/work/shop", "Git: shop (work)"]]]);
  });

  it("logs why the open tabs couldn't be renamed after one closed, renames none when the window can't list them, and still opens the next folder", async () => {
    fresh();
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let listed: number = 0;
    context.answer("listOpenDocumentsAsync", async () => {
      listed++;
      if (listed === 1)
        throw new Error("The part deactivated.");
      return null;
    });
    GitWorkspacePages.followClosed(context);

    context.raiseDocumentClosed("git.history", "/work/shop");
    context.raiseDocumentClosed("git.history", "/work/shop");
    await GitWorkspacePages.openRepositoryAsync(context, "/home/shop");

    expect([listed, context.callsOf("log"), context.callsOf("updateDocument"), context.callsOf("openDocument")]).toEqual([
      3, [["The open history tabs couldn't be renamed after one of them closed: Error: The part deactivated."]], [],
      [["git.history", "/home/shop", "Git: shop", { imageGlyph: "account_tree" }]]
    ]);
  });

  it("changes no restored tab when the window can't list them, and logs why when listing them fails", async () => {
    const withdrawn: FakeWindowPartContext = new FakeWindowPartContext();
    withdrawn.answer("listOpenDocumentsAsync", async () => null);
    const failing: FakeWindowPartContext = new FakeWindowPartContext();
    failing.answer("listOpenDocumentsAsync", async () => {
      throw new Error("The part deactivated.");
    });

    GitWorkspacePages.labelRestored(withdrawn);
    GitWorkspacePages.labelRestored(failing);
    await Wait.until(() => failing.callsOf("log").length === 1);

    expect([failing.callsOf("log"), failing.callsOf("updateDocument"), withdrawn.callsOf("log"), withdrawn.callsOf("updateDocument")]).toEqual([
      [["The restored history tabs couldn't be given Git's name and icon: Error: The part deactivated."]], [], [], []
    ]);
  });
});
