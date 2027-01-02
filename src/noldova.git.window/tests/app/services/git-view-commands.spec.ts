/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { type CommandContribution, NotificationHandle } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FileState, StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitViewPhase } from "../../../src/app/enums/git-view-phase.ts";
import { GitForcePushOffer } from "../../../src/app/models/git-force-push-offer.ts";
import { GitActionNotices } from "../../../src/app/services/git-action-notices.ts";
import { GitViewCommands } from "../../../src/app/services/git-view-commands.ts";
import { GitViewStateService } from "../../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../fixtures/git-view.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("GitViewCommands", () => {
  const id: string = "89abcdef0123456789abcdef0123456789abcdef";
  const changed = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified), GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)],
    new StatusUpstream("origin/main", 1, 1, false, id));
  const writes: Readonly<Record<string, null>> = { "git.fetch": null, "git.pull": null, "git.push": null, "git.stash": null, "git.stage": null, "git.commit": null, "git.createBranch": null };

  const commandOf = (name: string, context: FakeWindowPartContext = new FakeWindowPartContext()): CommandContribution => {
    const found: CommandContribution | undefined = GitViewCommands.contributions(new GitActionNotices(context, "git")).find(t => t.name === name);
    if (Object.isUndefined(found))
      throw new Error(`No command ${name}.`);
    return found;
  };
  const warning = (title: string, text: string): NotificationPost[] =>
    [new NotificationPost(QualifiedName.parse("git.actionWarning"), null, title, text, NotificationSeverity.Warning, null, [], null)];
  const noticeContext = (): FakeWindowPartContext => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    return context;
  };
  const enabled = (): readonly string[] => GitViewCommands.contributions(new GitActionNotices(new FakeWindowPartContext(), "git")).filter(t => t.isEnabled(null)).map(t => t.name);
  const disabled = (view: GitViewFixture, selector: string): boolean | null => view.all(selector).map(t => t instanceof HTMLButtonElement && t.disabled)[0] ?? null;

  it("names each of the Git view's actions as a command with its button's words, icon and, where a Git client's convention names one, its key", () => {
    expect(GitViewCommands.contributions(new GitActionNotices(new FakeWindowPartContext(), "git")).map(t => [t.name, t.title, t.icon, t.defaultKey?.text ?? null])).toEqual([
      ["git.fetchChanges", "Git: Fetch", "download", null],
      ["git.pullChanges", "Git: Pull", "arrow_downward", null],
      ["git.pushChanges", "Git: Push", "arrow_upward", "Mod+P"],
      ["git.stashChanges", "Git: Stash", "inventory_2", "Mod+Shift+S"],
      ["git.stageAll", "Git: Stage all", "add", null],
      ["git.commitChanges", "Git: Commit", "check", null],
      ["git.newBranch", "Git: New branch", "call_split", "Mod+Shift+N"],
      ["git.forcePushChanges", "Force push", "arrow_upward", null]
    ]);
  });

  it("leaves every command off while no Git view is open, so Search lists none, and lists Fetch for fetch once one shows a repository", async () => {
    const before: readonly string[] = enabled();
    await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": changed.toJson() });
    const found: readonly string[] = GitViewCommands.contributions(new GitActionNotices(new FakeWindowPartContext(), "git")).filter(t => t.isEnabled(null) && t.title.toLowerCase().includes("fetch")).map(t => t.title);

    expect([before, found]).toEqual([[], ["Git: Fetch"]]);
  });

  it("runs each command through the Git view's writer on the status it read, sending what its button sends", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.status": changed.toJson() });
    view.state.message.set("Fix the view");

    for (const name of ["git.fetchChanges", "git.pullChanges", "git.pushChanges", "git.stashChanges", "git.stageAll", "git.commitChanges"])
      await commandOf(name).runAsync(null);

    expect(["git.fetch", "git.pull", "git.push", "git.stash", "git.stage", "git.commit"].map(t => view.requested(t).length)).toEqual([1, 1, 1, 1, 1, 1]);
    expect([view.requested("git.stage")[0], view.requested("git.commit")[0]]).toEqual([
      { folder: GitFixtures.folder, paths: [], basedOn: "f1", all: true, progress: expect.any(String) }, { folder: GitFixtures.folder, message: "Fix the view", basedOn: "f1" }
    ]);
  });

  it("asks a new branch's name in the app's dialog and creates it, and creates none when the dialog is cancelled", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.status": changed.toJson() });
    const dialog = (): HTMLElement | null => document.querySelector("nol-git-bulk-branch-dialog");
    const answerAsync = async (selector: string, name: string | null): Promise<void> => {
      await view.untilAsync(() => !Object.isNull(dialog()));
      await view.fixture.whenStable();
      const field: HTMLInputElement | null | undefined = dialog()?.querySelector<HTMLInputElement>(".name");
      if (!Object.isNull(name) && !Object.isNullOrUndefined(field)) {
        field.value = name;
        field.dispatchEvent(new Event("input"));
        await view.fixture.whenStable();
      }
      dialog()?.querySelector<HTMLButtonElement>(selector)?.click();
    };

    const cancelled: Promise<unknown> = commandOf("git.newBranch").runAsync(null);
    await answerAsync(".cancel", null);
    await cancelled;
    const none: readonly unknown[] = view.requested("git.createBranch");
    const created: Promise<unknown> = commandOf("git.newBranch").runAsync(null);
    await answerAsync(".create", "feature/kit");
    await created;

    expect([none, view.requested("git.createBranch")]).toEqual([[], [{ folder: GitFixtures.folder, name: "feature/kit", basedOn: "f1", seen: GitFixtures.seen() }]]);
  });

  it.each([
    ["changes on a branch ahead and behind its upstream", changed, ["git.fetchChanges", "git.pullChanges", "git.pushChanges", "git.stashChanges", "git.stageAll", "git.newBranch"]],
    ["a clean branch with no upstream", GitFixtures.status(), ["git.fetchChanges", "git.pushChanges", "git.newBranch"]],
    ["a clean branch level with its upstream", GitFixtures.status([], new StatusUpstream("origin/main", 0, 0, false)), ["git.fetchChanges", "git.pullChanges", "git.newBranch"]],
    ["a branch whose upstream is gone", GitFixtures.status([], new StatusUpstream("origin/old", 0, 0, true)), ["git.fetchChanges", "git.newBranch"]],
    ["a detached head", GitFixtures.status([], null, { branch: null }), ["git.fetchChanges", "git.newBranch"]]
  ])("turns each command on exactly while its button is enabled, for %s", async (_, status, names) => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });

    expect(enabled()).toEqual(names);
    const buttons: Readonly<Record<string, string>> = { "git.pullChanges": ".pull", "git.pushChanges": ".push", "git.stageAll": "nol-git-file-group:last-of-type .move-all", "git.commitChanges": ".commit" };
    expect(Object.entries(buttons).flatMap(([name, selector]) => {
      const button: boolean | null = disabled(view, selector);
      return Object.isNull(button) || button === !commandOf(name).isEnabled(null) ? [] : [name];
    })).toEqual([]);
  });

  it("turns Commit on once a message is typed with files staged, as the Commit button, and every command off while a write runs", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": changed.toJson() });
    const before: boolean = commandOf("git.commitChanges").isEnabled(null);
    view.state.message.set("Fix the view");
    await view.fixture.whenStable();
    const typed: readonly boolean[] = [commandOf("git.commitChanges").isEnabled(null), disabled(view, ".commit") === false];
    view.state.busy.set(true);

    expect([before, typed, enabled()]).toEqual([false, [true, true], []]);
  });

  it("leaves Force push off and throws before pushing anything when run without the offer a push-refused notification carries", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.forcePush": null, "git.status": changed.toJson() });

    const isEnabled: boolean = commandOf("git.forcePushChanges").isEnabled(null);
    await expect(commandOf("git.forcePushChanges").runAsync(null)).rejects.toThrow();

    expect([isEnabled, commandOf("git.forcePushChanges").isEnabled(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson()),
      view.requested("git.forcePush"), document.querySelector("nol-git-force-push-dialog")]).toEqual([false, true, [], null]);
  });

  it("refuses an old notification before asking and a switch while the question is open even with the same remote tip", async () => {
    const view = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.forcePush": null, "git.status": changed.toJson() });
    const offer = GitForcePushOffer.of(GitFixtures.folder, changed, "to");
    const other = GitFixtures.status([], new StatusUpstream("origin/other", 1, 1, false, id), { branch: "other" });
    const command = commandOf("git.forcePushChanges");
    view.state.status.set(other);
    await command.runAsync(offer?.toJson() ?? null);
    expect(document.querySelector("nol-git-force-push-dialog")).toBeNull();
    view.state.status.set(changed);
    const asking = command.runAsync(offer?.toJson() ?? null);
    await view.untilAsync(() => !Object.isNull(document.querySelector("nol-git-force-push-dialog .force")));
    view.state.status.set(other);
    document.querySelector<HTMLButtonElement>("nol-git-force-push-dialog .force")?.click();
    await asking;
    expect(view.requested("git.forcePush")).toEqual([]);
  });

  it("asks before force pushing an offer, and force pushes with its commit only on Force push", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.forcePush": null, "git.status": changed.toJson() });
    const offer: GitForcePushOffer = new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to");
    const answerAsync = async (selector: string): Promise<void> => {
      await view.untilAsync(() => !Object.isNull(document.querySelector("nol-git-force-push-dialog " + selector)));
      document.querySelector<HTMLButtonElement>("nol-git-force-push-dialog " + selector)?.click();
    };

    const cancelled: Promise<unknown> = commandOf("git.forcePushChanges").runAsync(offer.toJson());
    await answerAsync(".cancel");
    await cancelled;
    await view.untilAsync(() => Object.isNull(document.querySelector("nol-git-force-push-dialog")));
    const none: readonly unknown[] = view.requested("git.forcePush");
    const forced: Promise<unknown> = commandOf("git.forcePushChanges").runAsync(offer.toJson());
    await answerAsync(".force");
    await forced;
    await view.untilAsync(() => Object.isNull(document.querySelector("nol-git-force-push-dialog")));

    expect([none, view.requested("git.forcePush")]).toEqual([[], [{ folder: GitFixtures.folder, expected: id, basedOn: "f1", destination: "to" }]]);
  });

  it("neither asks, force pushes nor fetches for a push-refused notification of a repository the Git view no longer shows, and says to show it first", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.forcePush": null, "git.status": changed.toJson() });
    const context: FakeWindowPartContext = noticeContext();

    await commandOf("git.forcePushChanges", context).runAsync(new GitForcePushOffer("/work/other", "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson());
    await commandOf("git.fetchChanges", context).runAsync({ folder: "/work/other" });

    expect([view.requested("git.forcePush"), view.requested("git.fetch"), document.querySelector("nol-git-force-push-dialog")]).toEqual([[], [], null]);
    expect(context.callsOf("postNotificationAsync")).toEqual([warning("Force push: other", "Show other in the Git view to force push it."),
      warning("Fetch: other", "Show other in the Git view to fetch it.")]);
  });

  it("says to show the repository first when a push-refused notification's action runs with no Git view open, which turns its Fetch on", async () => {
    const context: FakeWindowPartContext = noticeContext();
    const isEnabled: readonly boolean[] = [commandOf("git.fetchChanges").isEnabled(null), commandOf("git.fetchChanges").isEnabled({ folder: GitFixtures.folder })];

    await commandOf("git.forcePushChanges", context).runAsync(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson());
    await commandOf("git.fetchChanges", context).runAsync({ folder: GitFixtures.folder });

    expect(isEnabled).toEqual([false, true]);
    expect(context.callsOf("postNotificationAsync")).toEqual([warning("Force push: project", "Show project in the Git view to force push it."),
      warning("Fetch: project", "Show project in the Git view to fetch it.")]);
  });

  it("says Git is busy when a push-refused notification's action runs while the Git view shows its repository mid-action, and asks and fetches nothing", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.forcePush": null, "git.status": changed.toJson() });
    const context: FakeWindowPartContext = noticeContext();
    view.state.busy.set(true);

    await commandOf("git.forcePushChanges", context).runAsync(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson());
    await commandOf("git.fetchChanges", context).runAsync({ folder: GitFixtures.folder });

    expect([view.requested("git.fetch"), document.querySelector("nol-git-force-push-dialog")]).toEqual([[], null]);
    expect(context.callsOf("postNotificationAsync")).toEqual([warning("Force push: project", "Git is busy in project. Try to force push it again once that ends."),
      warning("Fetch: project", "Git is busy in project. Try to fetch it again once that ends.")]);
  });

  it("says Git is busy while the Git view reads the repository, and that Git couldn't read it after a read failed, and asks and fetches nothing", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.forcePush": null, "git.status": changed.toJson() });
    const context: FakeWindowPartContext = noticeContext();
    view.state.status.set(null);
    const phases: readonly GitViewPhase[] = [GitViewPhase.Loading, GitViewPhase.NotRepository, GitViewPhase.FolderUnreadable, GitViewPhase.GitMissing, GitViewPhase.GitTooOld];

    for (const phase of phases) {
      view.state.phase.set(phase);
      await commandOf("git.fetchChanges", context).runAsync({ folder: GitFixtures.folder });
    }
    view.state.phase.set(GitViewPhase.Failed);
    await commandOf("git.forcePushChanges", context).runAsync(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to").toJson());

    const unread: NotificationPost[] = warning("Fetch: project", "Git couldn't read project, so it can't fetch it. The Git view says why.");
    expect([view.requested("git.fetch"), document.querySelector("nol-git-force-push-dialog")]).toEqual([[], null]);
    expect(context.callsOf("postNotificationAsync")).toEqual([warning("Fetch: project", "Git is busy in project. Try to fetch it again once that ends."),
      unread, unread, unread, unread, warning("Force push: project", "Git couldn't read project, so it can't force push it. The Git view says why.")]);
  });

  it("fetches the repository a push-refused notification's Fetch names while the Git view shows it", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.status": changed.toJson() });
    const context: FakeWindowPartContext = noticeContext();

    await commandOf("git.fetchChanges", context).runAsync({ folder: GitFixtures.folder });

    expect([view.requested("git.fetch"), context.callsOf("postNotificationAsync")]).toEqual([[{ folder: GitFixtures.folder, basedOn: "f1" }], []]);
  });

  it("does nothing once the Git view closes, and keeps following the view that opened last when an earlier one closes", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, ...writes, "git.status": changed.toJson() });
    const other: GitViewStateService = TestBed.runInInjectionContext(() => new GitViewStateService());
    const detach: () => void = GitViewCommands.attach(other);
    view.fixture.destroy();
    await Wait.until(() => commandOf("git.fetchChanges").isEnabled(null));
    detach();

    await commandOf("git.fetchChanges").runAsync(null);

    expect([enabled(), view.requested("git.fetch")]).toEqual([[], []]);
  });
});
