/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";

import { HomeFolder } from "../../src/models/home-folder.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { RepositoryScanReader } from "../../src/services/repository-scan.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

class ScanWork {
  public readonly folder: string;

  public constructor(folder: string) {
    this.folder = folder;
  }

  public async repositoryAtAsync(...parts: string[]): Promise<string> {
    const folder: string = path.join(this.folder, ...parts);
    await mkdir(path.join(folder, ".git"), { recursive: true });
    return folder;
  }

  public static refusal(code: string, syscall: string): Error {
    return Object.assign(new Error(code), { code, syscall });
  }
}

describe("RepositoryScanReader", () => {
  let repository: RepositoryFixture;
  let work: string;
  let folders: ScanWork;
  const cleanUps: CleanUps = new CleanUps();
  let scans: RepositoryScanReader;
  let repositories: RepositoryReader;
  const signal: AbortSignal = new AbortController().signal;

  beforeAll(async () => {
    repository = await RepositoryFixture.createAsync();
    const supervisor: DesktopFixture = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => repository.disposeAsync());
    cleanUps.add(() => supervisor.disposeAsync());
    const runner: ProgramRunner = new ProgramRunner(supervisor.context);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    scans = new RepositoryScanReader(repositories, new HomeFolder(path.join(repository.root, "elsewhere"), new Set(["notes", "site"])));
  });

  afterAll(async () => {
    await cleanUps.runAsync();
  });

  beforeEach(async () => {
    work = await mkdtemp(path.join(repository.root, "work-"));
    folders = new ScanWork(work);
  });

  afterEach(() => {
    vi.mocked(readdir).mockReset();
  });

  test("answers that a folder in a repository is one, with the repository's top folder, without looking at its subfolders", async () => {
    await mkdir(path.join(repository.folder, "src", "inner", ".git"), { recursive: true });

    const scanned: GitRepositoryScan[] = [await scans.readAsync(repository.folder, signal), await scans.readAsync(path.join(repository.folder, "src"), signal)];

    const top: GitRepositoryScan = new GitRepositoryScan(ScanEnd.Repository, [path.resolve(repository.folder)]);
    assert.deepEqual(scanned, [top, top]);
  });

  test("finds the repositories in the subfolders, sorted, a worktree's .git file and one nested in another included", async () => {
    const site: string = await folders.repositoryAtAsync("site");
    const inner: string = await folders.repositoryAtAsync("site", "packages", "inner");
    const api: string = await folders.repositoryAtAsync("api");
    const linked: string = path.join(work, "linked");
    await mkdir(linked);
    await writeFile(path.join(linked, ".git"), "gitdir: /elsewhere\n");
    await mkdir(path.join(work, "notes", "drafts"), { recursive: true });
    await writeFile(path.join(work, "readme.txt"), "");

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);

    assert.deepEqual(scan, new GitRepositoryScan(ScanEnd.Complete, [api, linked, site, inner].toSorted()));
  });

  test("looks four folders down and no deeper", async () => {
    const fourth: string = await folders.repositoryAtAsync("1", "2", "3", "4");
    await folders.repositoryAtAsync("1", "2", "3", "4b", "5");

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);

    assert.deepEqual(scan.repositories, [fourth]);
  });

  test("skips build and dependency folders and doesn't follow a link to a folder", async () => {
    for (const skipped of ["node_modules", "_build", "bin", "obj", "dist", "target", "vendor", ".venv", "venv", "__pycache__", ".cache"])
      await folders.repositoryAtAsync(skipped, "kit");
    const kept: string = await folders.repositoryAtAsync("apps", "web");
    await symlink(kept, path.join(work, "shortcut"), process.platform === "win32" ? "junction" : "dir");

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);

    assert.deepEqual(scan.repositories, [kept]);
  });

  test("skips the home folder's protected folders from home or a folder above it, but scans one picked itself and a same-named folder deeper", async () => {
    const me: string = path.join(work, "me");
    await folders.repositoryAtAsync("me", "Desktop", "draft");
    await folders.repositoryAtAsync("me", "Documents", "paper");
    const code: string = await folders.repositoryAtAsync("me", "code", "site");
    const deeper: string = await folders.repositoryAtAsync("me", "code", "Desktop", "kit");
    const other: string = await folders.repositoryAtAsync("other", "api");
    const desktop: string = path.join(me, "Desktop");
    const homeScans: RepositoryScanReader = new RepositoryScanReader(repositories, new HomeFolder(me, new Set(["Desktop", "Documents"])));
    vi.mocked(readdir).mockClear();

    const scanned: GitRepositoryScan[] = [await homeScans.readAsync(me, signal), await homeScans.readAsync(work, signal)];
    const read: string[] = vi.mocked(readdir).mock.calls.map(t => path.relative(me, String(t[0])));
    const picked: GitRepositoryScan = await homeScans.readAsync(desktop, signal);

    assert.deepEqual(scanned, [new GitRepositoryScan(ScanEnd.Complete, [deeper, code].toSorted()),
      new GitRepositoryScan(ScanEnd.Complete, [deeper, code, other].toSorted())]);
    assert.deepEqual([read.filter(t => t.startsWith("Desktop") || t.startsWith("Documents")), picked],
      [[], new GitRepositoryScan(ScanEnd.Complete, [path.join(desktop, "draft")])]);
  });

  test("answers none for a folder with no repository under it, and that a folder gone or one it may not read can't be read", async () => {
    await mkdir(path.join(work, "notes", "drafts"), { recursive: true });

    const none: GitRepositoryScan = await scans.readAsync(work, signal);
    const gone: GitRepositoryScan = await scans.readAsync(path.join(work, "gone"), signal);
    vi.mocked(access).mockRejectedValueOnce(ScanWork.refusal("EACCES", "access"));
    const denied: GitRepositoryScan = await scans.readAsync(work, signal);
    vi.mocked(readdir).mockRejectedValueOnce(ScanWork.refusal("EPERM", "scandir"));
    const unlisted: GitRepositoryScan = await scans.readAsync(work, signal);
    vi.mocked(readdir).mockRejectedValueOnce(ScanWork.refusal("EIO", "scandir"));

    await assert.rejects(scans.readAsync(work, signal), { code: "EIO" });
    assert.deepEqual([none, gone, denied, unlisted], [new GitRepositoryScan(ScanEnd.Complete, []), new GitRepositoryScan(ScanEnd.Unreadable, []),
      new GitRepositoryScan(ScanEnd.Unreadable, []), new GitRepositoryScan(ScanEnd.Unreadable, [])]);
  });

  test("skips a subfolder it may not read, and fails on any other read failure", async () => {
    await folders.repositoryAtAsync("locked");
    const { readdir: realReaddir } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(readdir).mockImplementationOnce(realReaddir).mockRejectedValueOnce(ScanWork.refusal("EACCES", "scandir"));
    const denied: GitRepositoryScan = await scans.readAsync(work, signal);
    vi.mocked(readdir).mockImplementationOnce(realReaddir).mockRejectedValueOnce(ScanWork.refusal("EIO", "scandir"));

    await assert.rejects(scans.readAsync(work, signal), { code: "EIO" });
    assert.deepEqual([denied, (await scans.readAsync(work, signal)).repositories], [new GitRepositoryScan(ScanEnd.Complete, []), [path.join(work, "locked")]]);
  });

  test("stops at a thousand repositories, keeping the first by name and saying so", async () => {
    for (let index = 0; index < 1001; index++)
      await folders.repositoryAtAsync(`r${String(index).padStart(4, "0")}`);

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);

    assert.deepEqual([scan.end, scan.repositories.length, scan.repositories.at(-1)], [ScanEnd.RepositoryLimit, 1000, path.join(work, "r0999")]);
  });

  test("stops after reading ten thousand folders, saying so", async () => {
    for (let index = 0; index < 120; index++)
      await mkdir(path.join(work, `f${String(index).padStart(3, "0")}`));
    const { readdir: realReaddir } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    let listing: ReturnType<typeof realReaddir> | null = null;
    vi.mocked(readdir).mockImplementation(async (_folder, options) => await (listing ??= realReaddir(work, options)));

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);

    assert.deepEqual([scan, vi.mocked(readdir).mock.calls.length], [new GitRepositoryScan(ScanEnd.FolderLimit, []), 10_001]);
  });

  test("walks the subfolders in name order and keeps the repositories in it, whatever order the system lists them in", async () => {
    await folders.repositoryAtAsync("a");
    await mkdir(path.join(work, "b"));
    await folders.repositoryAtAsync("c");
    const { readdir: realReaddir } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(readdir).mockImplementation(async (folder, options) => (await realReaddir(folder, options)).toReversed());

    const scan: GitRepositoryScan = await scans.readAsync(work, signal);
    const read: string[] = vi.mocked(readdir).mock.calls.map(t => path.relative(work, String(t[0])));

    assert.deepEqual([scan, read], [new GitRepositoryScan(ScanEnd.Complete, [path.join(work, "a"), path.join(work, "c")]), ["", "a", "b", "c"]]);
  });

  test("stops when asked, and fails on a folder that isn't absolute", async () => {
    await folders.repositoryAtAsync("site");
    const stop: AbortController = new AbortController();
    stop.abort();

    await assert.rejects(scans.readAsync(work, stop.signal), { name: "AbortError" });
    await assert.rejects(scans.readAsync("work", signal), { name: "RepositoryNotAbsoluteException" });
  });
});
