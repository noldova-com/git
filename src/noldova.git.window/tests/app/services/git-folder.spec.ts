/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, signal, type WritableSignal } from "@angular/core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { GitFolderProvidedException } from "../../../src/app/exceptions/git-folder-provided.exception.ts";
import { GitFolder } from "../../../src/app/services/git-folder.ts";
import { GitFolderRoots } from "../../../src/app/services/git-folder-roots.ts";
import { FailedRequest } from "../../fixtures/git-fixtures.fixture.ts";
import { GitRootScans } from "../../fixtures/git-root-scans.fixture.ts";

describe("GitFolder", () => {
  const unregisters: (() => void)[] = [];

  afterEach(() => {
    for (const unregister of unregisters.splice(0))
      unregister();
  });

  it("has no folder and no failure until an app provides one", () => {
    expect([GitFolder.folder(), GitFolder.failure()]).toEqual([null, null]);
  });

  it("follows the provided folder as it changes", () => {
    const folder: WritableSignal<string | null> = signal("/work/one");
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), folder));

    const first: string | null = GitFolder.folder();
    folder.set("C:\\work\\two");
    const second: string | null = GitFolder.folder();
    folder.set("\\\\server\\share");

    expect([first, second, GitFolder.folder()]).toEqual(["/work/one", "C:\\work\\two", "\\\\server\\share"]);
  });

  it("puts a shown document's folder ahead of the provided one until it is released, and a stale release leaves a newer one in place", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));

    const releaseFirst: () => void = GitFolder.show("/work/first");
    const first: string | null = GitFolder.folder();
    const releaseSecond: () => void = GitFolder.show("/work/second");
    releaseFirst();
    const second: string | null = GitFolder.folder();
    releaseSecond();

    expect([first, second, GitFolder.folder()]).toEqual(["/work/first", "/work/second", "/work/provided"]);
  });

  it("ignores a shown folder while no folder is provided, and refuses a relative one", () => {
    unregisters.push(GitFolder.show("/work/shown"));
    const unprovided: string | null = GitFolder.folder();
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    unregisters.push(GitFolder.show("relative"));

    expect([unprovided, GitFolder.folder()]).toEqual([null, null]);
  });

  it("has no folder when the provider gives none, without a log line", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    unregisters.push(GitFolder.provide(context, signal(null)));

    expect([GitFolder.folder(), context.callsOf("log")]).toEqual([null, []]);
  });

  it("has no folder for a blank, relative or over-long folder, and says why in the providing app's log", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const folder: WritableSignal<string | null> = signal(" ");
    unregisters.push(GitFolder.provide(context, folder));

    const read: (string | null)[] = [];
    for (const next of [" ", "work/project", "C:work", `/${"a".repeat(4_096)}`]) {
      folder.set(next);
      read.push(GitFolder.folder());
    }

    expect(read).toEqual([null, null, null, null]);
    expect(GitFolder.failure()).toBeNull();
    expect(context.callsOf("log")).toEqual([
      ["The Git view shows no folder, since the app's folder could not be read: the folder is blank"],
      ["The Git view shows no folder, since the app's folder could not be read: the folder isn't an absolute path"],
      ["The Git view shows no folder, since the app's folder could not be read: the folder isn't an absolute path"],
      ["The Git view shows no folder, since the app's folder could not be read: the folder has more than 4096 characters"]
    ]);
  });

  it("has no folder but the failure's message when the provider throws, and says so in the providing app's log", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    unregisters.push(GitFolder.provide(context, computed((): string => {
      throw new Error("No chat is shown.");
    })));

    expect([GitFolder.folder(), GitFolder.failure(), context.callsOf("log")])
      .toEqual([null, "No chat is shown.", [["The Git view shows no folder, since the app's folder could not be read: Error: No chat is shown."]]]);
  });

  it("gives a thrown value that isn't an Error as the failure", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    unregisters.push(GitFolder.provide(context, computed((): string => {
      throw "No chat is shown.";
    })));

    expect([GitFolder.folder(), GitFolder.failure()]).toEqual([null, "No chat is shown."]);
  });

  it("refuses a second provider until the first is removed, and a removed provider's removal leaves the next in place", () => {
    const unregister: () => void = GitFolder.provide(new FakeWindowPartContext(), signal("/first"));

    expect(() => GitFolder.provide(new FakeWindowPartContext(), signal("/second"))).toThrow(GitFolderProvidedException);
    unregister();
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/second")));
    unregister();

    expect(GitFolder.folder()).toBe("/second");
  });

  it("follows whichever followed document is the active one, back and forth, ahead of a shown folder, and the shown or provided folder once none is", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    unregisters.push(GitFolder.show("/work/shown"));
    const first: WritableSignal<boolean> = signal(true);
    const second: WritableSignal<boolean> = signal(false);
    unregisters.push(GitFolder.follow(signal("/work/first"), first));
    const releaseSecond: () => void = GitFolder.follow(signal("/work/second"), second);
    const seen: (string | null)[] = [GitFolder.folder()];

    for (const [isFirst, isSecond] of [[false, true], [true, false], [false, false]] as const) {
      first.set(isFirst);
      second.set(isSecond);
      seen.push(GitFolder.folder());
    }
    second.set(true);
    releaseSecond();
    seen.push(GitFolder.folder());

    expect(seen).toEqual(["/work/first", "/work/second", "/work/first", "/work/shown", "/work/shown"]);
  });

  it("keeps the last active followed document's folder while a document that follows none is in front, ahead of the provided folder, until that document is released", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal(null)));
    const first: WritableSignal<boolean> = signal(false);
    const second: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/first"), first));
    const releaseSecond: () => void = GitFolder.follow(signal("/work/second"), second);
    const seen: (string | null)[] = [GitFolder.folder()];

    second.set(false);
    seen.push(GitFolder.folder());
    first.set(true);
    seen.push(GitFolder.folder());
    first.set(false);
    seen.push(GitFolder.folder());
    releaseSecond();
    seen.push(GitFolder.folder());

    expect(seen).toEqual(["/work/second", "/work/second", "/work/first", "/work/first", "/work/first"]);
  });

  it("gives the provided folder once the last active followed document is released while none is active", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    const active: WritableSignal<boolean> = signal(true);
    const release: () => void = GitFolder.follow(signal("/work/page"), active);
    const shownWhileActive: string | null = GitFolder.folder();
    active.set(false);
    const kept: string | null = GitFolder.folder();
    release();

    expect([shownWhileActive, kept, GitFolder.folder()]).toEqual(["/work/page", "/work/page", "/work/provided"]);
  });

  it("shows the repository its roots give, and gives those roots, until the returned removal stops them and frees the place for another provider", async () => {
    const scans: GitRootScans = new GitRootScans();
    const remove: () => void = GitFolder.provideRoots(scans.context, signal(["/work/site/src"]), signal(null));
    unregisters.push(remove);
    const provided: GitFolderRoots | null = GitFolder.roots();
    provided?.repositories();
    await scans.answerAsync("/work/site/src", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    const shown: string | null = GitFolder.folder();

    expect(() => GitFolder.provide(new FakeWindowPartContext(), signal("/second"))).toThrow(GitFolderProvidedException);
    remove();
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/second")));

    expect([provided instanceof GitFolderRoots, shown, provided?.repositories(), GitFolder.roots(), GitFolder.folder()])
      .toEqual([true, "/work/site", [], null, "/second"]);
  });

  it("shows the repository of the app's page that comes to the front while a history of another one stays open, there and back, and keeps none of either while no page has one", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: WritableSignal<readonly string[]> = signal(["/work/alpha"]);
    unregisters.push(GitFolder.provideRoots(scans.context, roots, signal(null)));
    const active: WritableSignal<boolean> = signal(false);
    unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
    const seen: (string | null)[] = [];
    const showAsync = async (isHistory: boolean, shown: readonly string[]): Promise<void> => {
      active.set(isHistory);
      roots.set(shown);
      seen.push(GitFolder.folder());
      for (const root of isHistory ? [] : shown)
        await scans.answerAsync(root, new GitRepositoryScan(ScanEnd.Repository, [root]));
      seen.push(GitFolder.folder());
    };

    GitFolder.folder();
    await scans.answerAsync("/work/alpha", new GitRepositoryScan(ScanEnd.Repository, ["/work/alpha"]));
    await showAsync(true, []);
    await showAsync(false, []);
    await showAsync(true, []);
    await showAsync(false, ["/work/beta"]);
    await showAsync(false, []);
    await showAsync(true, []);
    await showAsync(false, ["/work/beta"]);

    expect(seen).toEqual(["/work/alpha", "/work/alpha", "/work/alpha", "/work/alpha", "/work/alpha", "/work/alpha", null, "/work/beta", null, null, "/work/alpha", "/work/alpha",
      null, "/work/beta"]);
  });

  it("puts the Git document in front ahead of the app's page beside it, and that page's repository ahead once the document leaves the front", async () => {
    const scans: GitRootScans = new GitRootScans();
    unregisters.push(GitFolder.provideRoots(scans.context, signal(["/work/beta"]), signal(null)));
    const active: WritableSignal<boolean> = signal(false);
    unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
    GitFolder.folder();
    await scans.answerAsync("/work/beta", new GitRepositoryScan(ScanEnd.Repository, ["/work/beta"]));
    const seen: (string | null)[] = [GitFolder.folder()];
    active.set(true);
    seen.push(GitFolder.folder());
    active.set(false);
    seen.push(GitFolder.folder());

    expect(seen).toEqual(["/work/beta", "/work/alpha", "/work/beta"]);
  });

  it.each([["the repository itself", "/work/alpha"], ["a folder in it", "/work/alpha/src"], ["a folder around it", "/work"], ["another folder", "/work/beta"]] as const)(
    "shows no repository in place of a history's while the root of the app's page is looked through: %s", async (_name, root) => {
      const scans: GitRootScans = new GitRootScans();
      const roots: WritableSignal<readonly string[]> = signal([]);
      unregisters.push(GitFolder.provideRoots(scans.context, roots, signal(null)));
      const active: WritableSignal<boolean> = signal(true);
      unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
      GitFolder.folder();
      active.set(false);
      roots.set([root]);
      const waiting: readonly unknown[] = [GitFolder.folder(), GitFolder.isLooking()];
      await scans.answerAsync(root, new GitRepositoryScan(ScanEnd.Repository, ["/work/found"]));

      expect([waiting, GitFolder.folder(), GitFolder.isLooking()]).toEqual([[null, true], "/work/found", false]);
    });

  it.each([["none is chosen", null], ["it is the chosen one", "/work/alpha"]] as const)(
    "shows no repository until the scan of a history's own repository ends, and another root's when that scan fails, while %s", async (_name, chosen) => {
      const scans: GitRootScans = new GitRootScans();
      const roots: WritableSignal<readonly string[]> = signal([]);
      unregisters.push(GitFolder.provideRoots(scans.context, roots, signal(chosen)));
      const active: WritableSignal<boolean> = signal(true);
      unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
      const seen: (string | null)[] = [GitFolder.folder()];
      active.set(false);
      roots.set(["/work/alpha", "/work/beta"]);
      GitFolder.folder();
      await scans.answerAsync("/work/beta", new GitRepositoryScan(ScanEnd.Repository, ["/work/beta"]));
      seen.push(GitFolder.folder());
      await scans.answerAsync("/work/alpha", new FailedRequest("The scan failed."));
      seen.push(GitFolder.folder());

      expect(seen).toEqual(["/work/alpha", null, "/work/beta"]);
    });

  it("gives a failure and no repository, not even a history's from before, while the app's roots can't be read, and theirs once they can", async () => {
    const scans: GitRootScans = new GitRootScans();
    const isBroken: WritableSignal<boolean> = signal(false);
    const roots: WritableSignal<readonly string[]> = signal([]);
    unregisters.push(GitFolder.provideRoots(scans.context, computed(() => {
      if (isBroken())
        throw new Error("No chat is shown.");
      return roots();
    }), signal(null)));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
    GitFolder.folder();

    active.set(false);
    isBroken.set(true);
    const broken: readonly unknown[] = [GitFolder.folder(), GitFolder.failure(), GitFolder.isLooking(), GitFolder.known()];
    roots.set(["/work/beta"]);
    isBroken.set(false);
    GitFolder.folder();
    await scans.answerAsync("/work/beta", new GitRepositoryScan(ScanEnd.Repository, ["/work/beta"]));

    expect(broken).toEqual([null, "No chat is shown.", false, ["/work/alpha"]]);
    expect([GitFolder.folder(), GitFolder.failure()]).toEqual(["/work/beta", null]);
    expect(scans.context.callsOf("log")).toEqual([["The Git view shows no folder, since the app's folder could not be read: Error: No chat is shown."]]);
  });

  it("shows no repository while a root may still give the chosen one, and the first root's once none is chosen", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: WritableSignal<readonly string[]> = signal([]);
    const chosen: WritableSignal<string | null> = signal("/work/group/web");
    unregisters.push(GitFolder.provideRoots(scans.context, roots, chosen));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
    GitFolder.folder();
    active.set(false);
    roots.set(["/work/alpha", "/work/group"]);
    const seen: (string | null)[] = [GitFolder.folder()];
    await scans.answerAsync("/work/alpha", new GitRepositoryScan(ScanEnd.Repository, ["/work/alpha"]));
    seen.push(GitFolder.folder());
    chosen.set(null);
    seen.push(GitFolder.folder());

    expect(seen).toEqual([null, null, "/work/alpha"]);
  });

  it("keeps the folder a diff was opened from ahead of an older history's while that diff has yet to show", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: WritableSignal<readonly string[]> = signal(["/work/beta"]);
    unregisters.push(GitFolder.provideRoots(scans.context, roots, signal("/work/beta")));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/alpha"), active));
    GitFolder.folder();
    active.set(false);
    GitFolder.folder();
    await scans.answerAsync("/work/beta", new GitRepositoryScan(ScanEnd.Repository, ["/work/beta"]));
    const chosen: string | null = GitFolder.folder();
    GitFolder.expectDocument();
    roots.set([]);
    const opening: string | null = GitFolder.folder();
    GitFolder.expectNoDocument();

    expect([chosen, opening]).toEqual(["/work/beta", "/work/beta"]);
  });

  it("knows the repositories it has shown, those of the roots and those of open Git documents, each once, and forgets those shown for a removed provider", async () => {
    const scans: GitRootScans = new GitRootScans();
    const remove: () => void = GitFolder.provideRoots(scans.context, signal(["/work"]), signal(null));
    unregisters.push(remove);
    GitFolder.known();
    await scans.answerAsync("/work", new GitRepositoryScan(ScanEnd.Complete, ["/work/alpha", "/work/beta"]));
    const active: WritableSignal<boolean> = signal(true);
    const release: () => void = GitFolder.follow(signal("/home/gamma"), active);
    const open: readonly string[] = GitFolder.known().toSorted();
    release();
    const closed: readonly string[] = GitFolder.known().toSorted();
    remove();

    expect([open, closed, GitFolder.known()]).toEqual([["/home/gamma", "/work/alpha", "/work/beta"], ["/home/gamma", "/work/alpha", "/work/beta"], []]);
  });

  it("logs no failure from a scan that ends after its roots were removed", async () => {
    const scans: GitRootScans = new GitRootScans();
    const remove: () => void = GitFolder.provideRoots(scans.context, signal(["/work/site"]), signal(null));
    unregisters.push(remove);
    GitFolder.roots()?.repositories();
    remove();
    await scans.answerAsync("/work/site", new FailedRequest("The runtime stopped."));

    expect([scans.context.callsOf("log"), GitFolder.folder()]).toEqual([[], null]);
  });

  it("counts as overridden while a document is in front or an app shows a folder, not while a document is only kept, and releasing the kept one shows the provided folder", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/page"), active));
    const inFront: (string | boolean | null)[] = [GitFolder.isOverridden(), GitFolder.folder()];
    active.set(false);
    const kept: (string | boolean | null)[] = [GitFolder.isOverridden(), GitFolder.folder()];
    const releaseShown: () => void = GitFolder.show("/work/shown");
    const shown: boolean = GitFolder.isOverridden();
    releaseShown();
    GitFolder.releaseKept();

    expect([inFront, kept, shown, GitFolder.isOverridden(), GitFolder.folder()]).toEqual([[true, "/work/page"], [false, "/work/page"], true, false, "/work/provided"]);
  });

  it("keeps a document's hold when the kept one is released while that document is in front", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/page"), active));
    const inFront: string | null = GitFolder.folder();
    GitFolder.releaseKept();
    active.set(false);

    expect([inFront, GitFolder.isOverridden(), GitFolder.folder()]).toEqual(["/work/page", false, "/work/page"]);
  });

  it("keeps a document's hold when the kept one is released while an app shows a folder", () => {
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), signal("/work/provided")));
    const active: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.follow(signal("/work/page"), active));
    GitFolder.folder();
    active.set(false);
    const kept: string | null = GitFolder.folder();
    const releaseShown: () => void = GitFolder.show("/work/shown");
    const shown: string | null = GitFolder.folder();
    GitFolder.releaseKept();
    releaseShown();

    expect([kept, shown, GitFolder.folder()]).toEqual(["/work/page", "/work/shown", "/work/page"]);
  });

  it("gives an app's folder while its document is in front, ahead of the Git document in front last, gives that Git document's folder again while another document is in front, whatever the app gives, and none once no Git document is open", () => {
    const provided: WritableSignal<string | null> = signal("/work/project");
    const inFront: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided, inFront));
    const active: WritableSignal<boolean> = signal(false);
    const release: () => void = GitFolder.follow(signal("/work/diff"), active);
    active.set(true);
    const diff: string | null = GitFolder.folder();
    active.set(false);
    const back: string | null = GitFolder.folder();
    inFront.set(false);
    provided.set(null);
    const away: string | null = GitFolder.folder();
    provided.set("/work/ignored");
    const ignored: string | null = GitFolder.folder();
    release();

    expect([diff, back, away, ignored, GitFolder.folder()]).toEqual(["/work/diff", "/work/project", "/work/diff", "/work/diff", null]);
  });

  it("keeps an app's last answer while another document than a Git one is in front and a Git document is open, until the app's document is in front again", () => {
    const provided: WritableSignal<string | null> = signal("/work/project");
    const inFront: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided, inFront));
    GitFolder.folder();
    inFront.set(false);
    provided.set(null);
    const release: () => void = GitFolder.follow(signal("/work/diff"), signal(false));
    const kept: string | null = GitFolder.folder();
    provided.set("/work/other");
    inFront.set(true);
    const other: string | null = GitFolder.folder();
    release();

    expect([kept, other]).toEqual(["/work/project", "/work/other"]);
  });

  it("gives no folder for an app's document in front that has none, even with a Git document open, and keeps none for it while another document is in front", () => {
    const provided: WritableSignal<string | null> = signal("/work/project");
    const inFront: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided, inFront));
    unregisters.push(GitFolder.follow(signal("/work/diff"), signal(false)));
    GitFolder.folder();
    provided.set(null);
    const none: string | null = GitFolder.folder();
    inFront.set(false);
    const away: string | null = GitFolder.folder();

    expect([none, away]).toEqual([null, null]);
  });

  it("keeps an app's last answer while a diff Git opened has yet to show, until that diff's document follows and leaves", () => {
    const provided: WritableSignal<string | null> = signal("/work/project");
    const inFront: WritableSignal<boolean> = signal(true);
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided, inFront));
    GitFolder.folder();
    inFront.set(false);
    const unopened: string | null = GitFolder.folder();
    inFront.set(true);
    GitFolder.folder();
    GitFolder.expectDocument();
    inFront.set(false);
    provided.set(null);
    const opening: string | null = GitFolder.folder();
    const release: () => void = GitFolder.follow(signal("/work/project"), signal(false));
    const followed: string | null = GitFolder.folder();
    release();

    expect([unopened, opening, followed, GitFolder.folder()]).toEqual([null, "/work/project", "/work/project", null]);
  });

  it.each<[string, string | null]>([["no folder", null], ["another folder", "/work/other"]])(
    "keeps the folder shown while a diff Git opened has yet to show, when the app doesn't say whether its document is in front and gives %s meanwhile, until that diff's document follows and leaves",
    (_name, meanwhile) => {
      const provided: WritableSignal<string | null> = signal("/work/project");
      unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided));
      GitFolder.expectDocument();
      provided.set(meanwhile);
      const seen: (string | null)[] = [GitFolder.folder()];
      const releaseFirst: () => void = GitFolder.follow(signal("/work/project"), signal(true));
      seen.push(GitFolder.folder());
      GitFolder.expectDocument();
      releaseFirst();
      seen.push(GitFolder.folder());
      const releaseSecond: () => void = GitFolder.follow(signal("/work/project"), signal(true));
      seen.push(GitFolder.folder());
      releaseSecond();
      seen.push(GitFolder.folder());

      expect(seen).toEqual(["/work/project", "/work/project", "/work/project", "/work/project", meanwhile]);
    });

  it("gives the app's folder again once a diff isn't expected any more, and a second after the last open when that diff never shows", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const provided: WritableSignal<string | null> = signal("/work/project");
    unregisters.push(GitFolder.provide(new FakeWindowPartContext(), provided));
    GitFolder.expectDocument();
    provided.set("/work/other");
    const held: string | null = GitFolder.folder();
    GitFolder.expectNoDocument();
    const seen: (string | null)[] = [held, GitFolder.folder()];
    provided.set("/work/project");
    GitFolder.expectDocument();
    provided.set("/work/other");
    vi.advanceTimersByTime(600);
    GitFolder.expectDocument();
    vi.advanceTimersByTime(999);
    seen.push(GitFolder.folder());
    vi.advanceTimersByTime(1);
    seen.push(GitFolder.folder());

    expect(seen).toEqual(["/work/project", "/work/other", "/work/project", "/work/other"]);
  });

  it("keeps no folder for an app whose answer threw before another document came to the front", () => {
    const inFront: WritableSignal<boolean> = signal(true);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    unregisters.push(GitFolder.provide(context, computed((): string => {
      throw new Error("No chat is shown.");
    }), inFront));
    const failure: string | null = GitFolder.failure();
    inFront.set(false);
    unregisters.push(GitFolder.follow(signal("/work/diff"), signal(false)));

    expect([failure, GitFolder.folder(), GitFolder.failure()]).toEqual(["No chat is shown.", null, null]);
  });
});
