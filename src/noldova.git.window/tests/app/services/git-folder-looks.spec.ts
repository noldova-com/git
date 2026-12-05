/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFolderLook } from "../../../src/app/models/git-folder-look.ts";
import { GitFolderLooks } from "../../../src/app/services/git-folder-looks.ts";
import { GitRepositoryScans } from "../../../src/app/services/git-repository-scans.ts";
import { GitRuntimeClient } from "../../../src/app/services/git-runtime-client.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../fixtures/git-held-requests.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

class Looking {
  public static readonly folder: string = "/work/group";
  public static readonly found: JsonValue = new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api"]).toJson();

  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly held: GitHeldRequests = new GitHeldRequests(this.context, ["git.scanRepositories"]);
  public readonly client: GitRuntimeClient = new GitRuntimeClient(this.context);
  public readonly offered: string[] = [];
  public readonly reported: unknown[] = [];

  public get scans(): number {
    return this.context.callsOf("requestAsync").filter(t => t[0] === "git.scanRepositories").length;
  }

  public offerAs(name: string): (folder: string, scan: GitRepositoryScan) => void {
    return (_folder: string, scan: GitRepositoryScan): void => {
      this.offered.push(`${name} ${scan.repositories.join(",")}`);
    };
  }

  public join(offer: (folder: string, scan: GitRepositoryScan) => void): GitFolderLook {
    return GitFolderLooks.join(Looking.folder, this.client, offer, error => this.reported.push(error), true);
  }
}

class KeptOffer {
  public static readonly repositories: readonly string[] = ["/work/group/api", "/work/group/site", "/work/group/lib"];

  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly look: GitFolderLook = new GitFolderLook(Looking.folder);
  public readonly offered: string[] = [];
  public readonly offer: (shown: string, scan: GitRepositoryScan) => void = (shown: string, scan: GitRepositoryScan): void => {
    this.offered.push(`${shown} ${scan.repositories.join(",")}`);
  };

  private readonly waiting: (() => void)[] = [];

  public constructor(gone: readonly string[], broken: readonly string[], held: boolean) {
    this.context.answer("requestAsync", async (method: string, params: unknown): Promise<JsonValue> => {
      if (held)
        await new Promise<void>(resolve => this.waiting.push(resolve));
      if (KeptOffer.names(params, gone))
        throw GitFixtures.failure(FailureCode.NotRepository);
      if (KeptOffer.names(params, broken))
        throw GitFixtures.failure(FailureCode.Git, null, "It broke.");
      return GitFixtures.answerFor({ "git.branches": GitFixtures.branches("main", ["main"]).toJson() }, method);
    });
    this.look.offers.add(this.offer);
  }

  public get asked(): number {
    return this.context.callsOf("requestAsync").filter(t => t[0] === "git.branches").length;
  }

  public offerAsync(found: readonly string[] = KeptOffer.repositories): Promise<void> {
    return GitFolderLooks.offerKeptAsync(this.look, new GitRepositoryScan(ScanEnd.FolderLimit, found), new GitRuntimeClient(this.context), this.offer);
  }

  public async releaseAsync(count: number): Promise<number> {
    await Wait.until(() => this.waiting.length >= count);
    const asked: number = this.asked;
    for (const open of this.waiting.splice(0))
      open();
    return asked;
  }

  private static names(params: unknown, folders: readonly string[]): boolean {
    return Object.isObject(params) && "folder" in params && folders.some(t => t === params.folder);
  }
}

describe("GitFolderLooks", () => {
  it("looks once for a folder however many join, offers the answer only to the one that joined last, and keeps it on the look", async () => {
    const looking: Looking = new Looking();
    const first: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("first");
    const second: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("second");
    const look: GitFolderLook = looking.join(first);
    const again: GitFolderLook = looking.join(second);
    const before: string = look.text();
    const scanBefore: unknown = look.scan();
    await looking.held.answerAsync("git.scanRepositories", Looking.found);
    await Wait.until(() => look.text() !== before);
    GitFolderLooks.leave(look, first);
    GitFolderLooks.leave(again, second);

    expect([scanBefore, look.scan()?.repositories]).toEqual([null, ["/work/group/api"]]);
    expect([look === again, looking.scans, looking.offered, before, look.text()]).toEqual([true, 1, ["second /work/group/api"],
      "This folder, /work/group, isn't inside a Git repository. Looking for repositories under it…",
      "This folder, /work/group, isn't inside a Git repository. Choose from the repositories under it."]);
  });

  it("offers nothing once everyone has left before the answer, and looks again for the next to join, the old answer touching only the old look", async () => {
    const looking: Looking = new Looking();
    const gone: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("gone");
    const back: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("back");
    const old: GitFolderLook = looking.join(gone);
    GitFolderLooks.leave(old, gone);
    const look: GitFolderLook = looking.join(back);
    await looking.held.answerAsync("git.scanRepositories", Looking.found);
    await Wait.until(() => !old.text().endsWith("…"));
    const offeredAfterOld: readonly string[] = [...looking.offered];
    await looking.held.answerAsync("git.scanRepositories", new GitRepositoryScan(ScanEnd.Complete, []).toJson());
    await Wait.until(() => !look.text().endsWith("…"));
    GitFolderLooks.leave(look, back);

    expect([old === look, looking.scans, offeredAfterOld, looking.offered, look.text()]).toEqual([false, 2, [], [],
      "This folder, /work/group, isn't inside a Git repository, and no folder under it holds one. Open a folder inside a repository, or initialize one here."]);
  });

  it("offers nothing and finds nothing under a folder that became a repository while it looked, though the answer names that repository's top", async () => {
    const looking: Looking = new Looking();
    const offer: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("one");
    const look: GitFolderLook = looking.join(offer);
    await looking.held.answerAsync("git.scanRepositories", new GitRepositoryScan(ScanEnd.Repository, ["/work"]).toJson());
    await Wait.until(() => !look.text().endsWith("…"));
    GitFolderLooks.leave(look, offer);

    expect([looking.offered, GitRepositoryScans.foundIn(look), look.text()]).toEqual([[], null,
      "This folder, /work/group, isn't inside a Git repository, and no folder under it holds one. Open a folder inside a repository, or initialize one here."]);
  });

  it("says a failed look plainly, with how to open a repository, and reports the failure", async () => {
    const looking: Looking = new Looking();
    const offer: (folder: string, scan: GitRepositoryScan) => void = looking.offerAs("one");
    const look: GitFolderLook = looking.join(offer);
    await looking.held.answerAsync("git.scanRepositories", GitFixtures.failure(FailureCode.Git, null, "It broke."));
    await Wait.until(() => !look.text().endsWith("…"));
    GitFolderLooks.leave(look, offer);

    expect(look.scan()).toBeNull();
    expect([look.text(), looking.reported.length, looking.offered]).toEqual([
      "This folder, /work/group, isn't inside a Git repository. Open a folder inside a repository, or use Add repository on the Dashboard to look for the ones under it.", 1, []]);
  });

  describe("offering a kept answer again", () => {
    it("drops each repository that's gone since the look, keeping one whose check failed for another reason, and offers the rest with the look's folder", async () => {
      const kept: KeptOffer = new KeptOffer(["/work/group/api"], ["/work/group/lib"], false);
      await kept.offerAsync();

      expect([kept.asked, kept.offered, kept.look.scan()?.end, kept.look.scan()?.repositories, kept.look.text(), kept.look.checking()]).toEqual([3,
        ["/work/group /work/group/site,/work/group/lib"], ScanEnd.FolderLimit, ["/work/group/site", "/work/group/lib"],
        "This folder, /work/group, isn't inside a Git repository. Choose from the repositories under it.", false]);
    });

    it("offers nothing once every repository is gone, keeping no repository and saying none was found", async () => {
      const kept: KeptOffer = new KeptOffer(KeptOffer.repositories, [], false);
      await kept.offerAsync();

      expect([kept.offered, kept.look.scan()?.repositories, kept.look.text()]).toEqual([[], [],
        "This folder, /work/group, isn't inside a Git repository, and none of the first 10,000 folders under it holds one. Open a folder further down, or one inside a repository."]);
    });

    it("checks once however often it's asked while checking, and offers once", async () => {
      const kept: KeptOffer = new KeptOffer([], [], true);
      const first: Promise<void> = kept.offerAsync();
      const checking: boolean = kept.look.checking();
      const second: Promise<void> = kept.offerAsync();
      await kept.releaseAsync(3);
      await Promise.all([first, second]);

      expect([checking, kept.asked, kept.offered, kept.look.checking()]).toEqual([true, 3, ["/work/group /work/group/api,/work/group/site,/work/group/lib"], false]);
    });

    it("offers nothing to one that left the look while it checked, though it keeps what it found", async () => {
      const kept: KeptOffer = new KeptOffer(["/work/group/api"], [], true);
      const offering: Promise<void> = kept.offerAsync();
      GitFolderLooks.leave(kept.look, kept.offer);
      await kept.releaseAsync(3);
      await offering;

      expect([kept.offered, kept.look.scan()?.repositories]).toEqual([[], ["/work/group/site", "/work/group/lib"]]);
    });

    it("checks at most a few repositories at a time", async () => {
      const kept: KeptOffer = new KeptOffer([], [], true);
      const found: readonly string[] = ["a", "b", "c", "d", "e", "f"].map(t => `/work/group/${t}`);
      const offering: Promise<void> = kept.offerAsync(found);
      const first: number = await kept.releaseAsync(4);
      await kept.releaseAsync(2);
      await offering;

      expect([first, kept.asked, kept.offered.length]).toEqual([4, 6, 1]);
    });
  });
});
