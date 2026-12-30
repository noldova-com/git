/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { FailureCode, GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFolderRoots } from "../../../src/app/services/git-folder-roots.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitRootScans } from "../../fixtures/git-root-scans.fixture.ts";

describe("GitFolderRoots", () => {
  it("lists the repositories under each root and a root's own repository by its top, in root order and once each", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/work/group", "/work/site/src", "/work/group/api"]), signal(null));

    const before: readonly string[] = roots.repositories();
    await scans.answerAsync("/work/site/src", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    const folderBeforeFirst: string | null = roots.folder();
    await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    await scans.answerAsync("/work/group/api", new GitRepositoryScan(ScanEnd.Repository, ["/work/group/api"]));

    expect([before, scans.asked, folderBeforeFirst]).toEqual([[], ["/work/group", "/work/site/src", "/work/group/api"], null]);
    expect([roots.repositories(), roots.folder()]).toEqual([["/work/group/api", "/work/group/web", "/work/site"], "/work/group/api"]);
  });

  it("gives the first root with a repository its first one, and the first root when no root holds a repository", async () => {
    const scans: GitRootScans = new GitRootScans();
    const shown: WritableSignal<readonly string[]> = signal(["/work/notes", "/work/locked", "/work/huge"]);
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, shown, signal(null));

    roots.repositories();
    await scans.answerAsync("/work/notes", new GitRepositoryScan(ScanEnd.Complete, []));
    await scans.answerAsync("/work/locked", new GitRepositoryScan(ScanEnd.Unreadable, []));
    await scans.answerAsync("/work/huge", new GitRepositoryScan(ScanEnd.FolderLimit, ["/work/huge/one"]));
    const withOne: string | null = roots.folder();
    shown.set(["/work/notes", "/work/locked"]);

    expect([withOne, roots.repositories(), roots.folder()]).toEqual(["/work/huge/one", [], "/work/notes"]);
  });

  it("takes the root itself as its repository when an older runtime's answer that the root is in one names no top folder", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/work/site/src"]), signal(null));

    roots.repositories();
    await scans.answerAsync("/work/site/src", new GitRepositoryScan(ScanEnd.Repository, []));

    expect([roots.repositories(), roots.folder()]).toEqual([["/work/site/src"], "/work/site/src"]);
  });

  it("has no repository and no folder with no root", () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal([]), signal(null));

    expect([roots.repositories(), roots.folder(), scans.asked]).toEqual([[], null, []]);
  });

  it("keeps the chosen repository while roots are scanned, falls back to the first repository once its root is removed, and shows it again as soon as it returns as a root", async () => {
    const scans: GitRootScans = new GitRootScans();
    const shown: WritableSignal<readonly string[]> = signal(["/work/group", "/work/site"]);
    const chosen: WritableSignal<string | null> = signal("/work/site");
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, shown, chosen);
    const seen: (string | null)[] = [];

    roots.repositories();
    seen.push(roots.folder());
    await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]));
    await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    seen.push(roots.folder());
    shown.set(["/work/group"]);
    seen.push(roots.folder());
    shown.set(["/work/group", "/work/site"]);
    seen.push(roots.folder());
    await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    seen.push(roots.folder());

    expect(seen).toEqual(["/work/site", "/work/site", "/work/group/api", "/work/site", "/work/site"]);
    expect([scans.asked, chosen()]).toEqual([["/work/group", "/work/site", "/work/site"], "/work/site"]);
  });

  it.each([["in a root", "/work/group/web", null], ["around a root", "/work", null], ["another folder than every root", "/home/web", "/work/site"],
    ["a folder whose name starts as a root's", "/work/group-2", "/work/site"]] as const)(
    "shows neither a chosen repository from before nor another one while a root still scanned may list it: %s", async (_name, chosen, meanwhile) => {
      const scans: GitRootScans = new GitRootScans();
      const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/work/site", "/work/group"]), signal(chosen));

      const seen: (string | null)[] = [roots.folder()];
      await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
      seen.push(roots.folder());
      await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
      seen.push(roots.folder());

      expect(seen).toEqual([null, meanwhile, chosen === "/work/group/web" ? chosen : "/work/site"]);
    });

  it("falls back to the first repository at once when the chosen one's root is removed while another root is still scanned", async () => {
    const scans: GitRootScans = new GitRootScans();
    const shown: WritableSignal<readonly string[]> = signal(["/work/group", "/work/site"]);
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, shown, signal("/work/site"));

    roots.repositories();
    await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]));
    await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    shown.set(["/work/group", "/work/notes"]);
    const whileScanning: string | null = roots.folder();
    await scans.answerAsync("/work/notes", new GitRepositoryScan(ScanEnd.Complete, []));

    expect([whileScanning, roots.folder()]).toEqual(["/work/group/api", "/work/group/api"]);
  });

  it("chooses only a listed repository", async () => {
    const scans: GitRootScans = new GitRootScans();
    const chosen: WritableSignal<string | null> = signal(null);
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/work/group"]), chosen);

    roots.repositories();
    await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", "/work/group/web"]));
    roots.choose("/work/elsewhere");
    const unlisted: string | null = chosen();
    roots.choose("/work/group/web");

    expect([unlisted, chosen(), roots.folder()]).toEqual([null, "/work/group/web", "/work/group/web"]);
  });

  it("scans four roots at once, starts the next as one ends, and skips a root removed while it waited", async () => {
    const scans: GitRootScans = new GitRootScans();
    const shown: WritableSignal<readonly string[]> = signal(["/r/1", "/r/2", "/r/3", "/r/4", "/r/5", "/r/6"]);
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, shown, signal(null));

    roots.repositories();
    const first: readonly string[] = [...scans.asked];
    shown.set(["/r/1", "/r/2", "/r/3", "/r/4", "/r/6"]);
    roots.repositories();
    await scans.answerAsync("/r/1", new GitRepositoryScan(ScanEnd.Complete, []));

    expect([first, scans.asked]).toEqual([["/r/1", "/r/2", "/r/3", "/r/4"], ["/r/1", "/r/2", "/r/3", "/r/4", "/r/6"]]);
  });

  it("drops the late answer of a root removed while it was scanned", async () => {
    const scans: GitRootScans = new GitRootScans();
    const shown: WritableSignal<readonly string[]> = signal(["/work/group", "/work/site"]);
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, shown, signal(null));

    roots.repositories();
    shown.set(["/work/group"]);
    roots.repositories();
    await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));
    await scans.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, []));

    expect([roots.repositories(), roots.folder()]).toEqual([[], "/work/group"]);
  });

  it("lists nothing from a root whose scan fails, and says why in the providing app's log", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/work/locked", "/work/lost", "/work/site"]), signal(null));

    roots.repositories();
    await scans.answerAsync("/work/locked", GitFixtures.failure(FailureCode.Git, null, "Permission denied."));
    await scans.answerAsync("/work/lost", new Error("The runtime stopped."));
    await scans.answerAsync("/work/site", new GitRepositoryScan(ScanEnd.Repository, ["/work/site"]));

    expect([roots.repositories(), roots.folder()]).toEqual([["/work/site"], "/work/site"]);
    expect(scans.context.callsOf("log")).toEqual([
      ["Git couldn't look for repositories in /work/locked: Permission denied."],
      ["Git couldn't look for repositories in /work/lost: Error: The runtime stopped."]
    ]);
  });

  it("drops every answer, logs no failure and starts no scan once stopped", async () => {
    const scans: GitRootScans = new GitRootScans();
    const roots: GitFolderRoots = new GitFolderRoots(scans.context, signal(["/r/1", "/r/2", "/r/3", "/r/4", "/r/5"]), signal(null));

    roots.repositories();
    roots.stop();
    await scans.answerAsync("/r/1", new GitRepositoryScan(ScanEnd.Complete, ["/r/1/api"]));
    await scans.answerAsync("/r/2", GitFixtures.failure(FailureCode.Git));

    expect([roots.repositories(), roots.folder(), scans.asked, scans.context.callsOf("log")]).toEqual([[], null, ["/r/1", "/r/2", "/r/3", "/r/4"], []]);
  });
});
