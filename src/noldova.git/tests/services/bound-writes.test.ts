/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, link, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { FailureCode, GitChangeParams } from "@noldova/git.protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { RepositoryMovedException } from "../../src/exceptions/repository-moved.exception.ts";
import type { IGitWrite } from "../../src/interfaces/i-git-write.ts";
import { GitPath } from "../../src/models/git-path.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { ChangeWriter } from "../../src/services/change.writer.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { Journal } from "../../src/services/journal.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryIdentity } from "../../src/services/repository-identity.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { WriteRunner } from "../../src/services/write.runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { WriteWorks } from "../fixtures/write-works.fixture.ts";

type Step = () => Promise<unknown>;

// Runs a step while a save waits for it to say whether the file is one of the app's databases.
class WaitingDatabases extends AppDatabases {
  public onAsked: Step | null = null;

  public constructor() {
    super(null);
  }

  public override async includesAsync(file: string): Promise<boolean> {
    await this.onAsked?.();
    return await super.includesAsync(file);
  }
}

const WRITES = ["save", "save in place", "stage", "unstage", "stage change", "unstage change"] as const;
const CHANGES = ["the linked worktree names another repository", "another checkout is in its place"] as const;
const LAST = "right before it writes";
const MOMENTS = ["while it is prepared", "while it asks for the databases", LAST] as const;

describe("A write bound to the repository its diff was read in", () => {
  let template: RepositoryFixture;
  let desktop: DesktopFixture;
  let repository: RepositoryFixture;
  let runner: ProgramRunner;
  let statuses: StatusReader;
  let reader: RepositoryReader;
  let writes: WriteRunner;
  let folder: string;
  let away: string;
  let folders: RepositoryFolders;
  let otherGitFolder: string;
  const databases: WaitingDatabases = new WaitingDatabases();
  const cleanUps: CleanUps = new CleanUps();

  const gitAsync = async (...gitArguments: string[]): Promise<string> => (await repository.runGitAsync(gitArguments)).trim();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    desktop = await DesktopFixture.createAsync(template.supervisorEnvironment());
  });

  afterAll(async () => {
    await desktop.disposeAsync();
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    databases.onAsked = null;
    const other = path.join(repository.root, "other");
    [folder, away] = [path.join(repository.root, "linked"), path.join(repository.root, "away")];
    await gitAsync("worktree", "add", "--quiet", folder);
    await gitAsync("clone", "--quiet", repository.folder, other);
    await gitAsync("-C", other, "worktree", "add", "--quiet", path.join(repository.root, "other-linked"));
    runner = new ProgramRunner(desktop.context);
    statuses = new StatusReader(runner, AppDatabases.none);
    reader = new RepositoryReader(runner, new GitVersionReader(runner));
    folders = await reader.readAsync(folder);
    otherGitFolder = (await reader.readAsync(path.join(repository.root, "other-linked"))).gitFolder;
    writes = new WriteRunner(statuses, new RefSnapshotReader(runner, desktop.context), new Journal(), () => undefined, () => undefined, () => false, WriteWorks.unreported());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  // Each change ends with what puts it back, and leaves every folder found before it where it was, or another one with the same content.
  const changeAsync = async (change: (typeof CHANGES)[number]): Promise<Step> => {
    if (change === "another checkout is in its place") {
      await rename(folder, away);
      await cp(away, folder, { recursive: true });
      return () => rename(folder, `${away}-${Date.now()}`).then(() => rename(away, folder));
    }
    const file = path.join(folder, ".git");
    const before = await readFile(file);
    // Git hides this file on Windows, which lets nobody write over a hidden one.
    const replaceAsync = async (content: string | Buffer): Promise<void> => {
      await unlink(file);
      await writeFile(file, content);
    };
    await replaceAsync(`gitdir: ${otherGitFolder.replaceAll("\\", "/")}\n`);
    return () => replaceAsync(before);
  };

  const writeOf = (name: (typeof WRITES)[number], basedOn: string): IGitWrite => {
    const filters = new FilterOptionsReader(runner);
    const hooks = new HooksReader(runner, AppDatabases.none);
    const file = new GitPath("a.txt", undefined);
    const change = new GitChangeParams(folder, "a.txt", 0, 1, 0, 1, "a\n", "changed\n", basedOn);
    switch (name) {
      case "save":
      case "save in place":
        return new SaveFileWriter(new FileCopier(desktop.context, process.platform), databases, "a.txt", "saved\n", "changed\n");
      case "stage":
        return new StageWriter(runner, hooks, filters, [file]);
      case "unstage":
        return new UnstageWriter(runner, hooks, [file]);
      default:
        return new ChangeWriter(runner, databases, filters, change, name === "unstage change");
    }
  };

  const stateAsync = async (): Promise<readonly string[]> => await Promise.all([
    readFile(path.join(folder, "a.txt"), "utf8"), ...[folders.gitFolder, otherGitFolder].map(t => gitAsync(`--git-dir=${t}`, "ls-files", "--stage"))]);

  test.for(WRITES.flatMap(t => CHANGES.map(u => [t, u] as const)))("writes nothing for %s when %s at any moment, and writes once nothing did", async ([name, change]) => {
    await writeFile(path.join(folder, "a.txt"), "changed\n");
    if (name === "save in place")
      await link(path.join(folder, "a.txt"), path.join(repository.root, "name.txt"));
    if (name.startsWith("unstage"))
      await gitAsync("-C", folder, "add", "a.txt");
    const isSave = name.startsWith("save");
    const params = { folder, repository: await RepositoryIdentity.ofAsync(folders) };
    const before = await stateAsync();
    const runAsync = async (moment: (typeof MOMENTS)[number] | null): Promise<void> => {
      let looks = 0;
      const undos: Step[] = [];
      const moveAsync = async (): Promise<void> => {
        undos.push(await changeAsync(change));
      };
      databases.onAsked = isSave && moment === "while it asks for the databases" ? moveAsync : null;
      const basedOn = (await statuses.readAsync(folders)).fingerprint;
      try {
        await writes.runAsync(folders, basedOn, writeOf(name, basedOn), null, undefined, undefined, async () => {
          looks++;
          if (looks === (moment === LAST ? 2 : moment === "while it is prepared" ? 1 : 0))
            await moveAsync();
          await reader.requireStillBoundAsync(params);
        });
      } finally {
        assert.ok(looks >= (moment === "while it is prepared" ? 1 : 2));
        for (const undoAsync of undos) {
          const found = await stateAsync();
          await undoAsync();
          assert.deepEqual(found, before);
        }
      }
    };
    // Windows renames no folder while a file in it is open, as the one a save writes is by then.
    const moments = MOMENTS.filter(t => (isSave || t !== "while it asks for the databases") && (!isSave || t !== LAST || change === CHANGES[0] || process.platform !== "win32"));

    for (const moment of moments)
      await assert.rejects(runAsync(moment), t => t instanceof RepositoryMovedException && t.code === FailureCode.Refused, moment);
    const refused = await stateAsync();
    await runAsync(null);

    assert.deepEqual(refused, before);
    assert.notDeepEqual(await stateAsync(), before);
  });
});
