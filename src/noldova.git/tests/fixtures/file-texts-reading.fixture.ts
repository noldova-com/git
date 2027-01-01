/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import type { JsonObject } from "@noldova/context.json";

import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryIdentity } from "../../src/services/repository-identity.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import type { CleanUps } from "./clean-ups.fixture.ts";
import { DesktopFixture } from "./desktop.fixture.ts";
import { RepositoryFixture } from "./repository.fixture.ts";

// A test's repository, copied from the specs' template, with Noldova Desktop's processes over it, read through the
// module's readers. Its folders are read once, as they stay the same while a test changes the repository, so each read
// runs only the git the reader itself runs.
export class FileTextsReading {
  private folders: Promise<RepositoryFolders> | null = null;
  private readonly repositories: RepositoryReader;
  public readonly repository: RepositoryFixture;
  public readonly runner: ProgramRunner;
  public readonly supervisor: DesktopFixture;

  public constructor(repository: RepositoryFixture, supervisor: DesktopFixture) {
    this.repository = repository;
    this.supervisor = supervisor;
    this.runner = new ProgramRunner(supervisor.context);
    this.repositories = new RepositoryReader(this.runner, new GitVersionReader(this.runner));
  }

  // The repository each test copies: the fixture's a.txt, then b.txt and a binary d.bin, committed.
  public static async createTemplateAsync(): Promise<RepositoryFixture> {
    const template = await RepositoryFixture.createAsync();
    await template.writeAsync("b.txt", "b\n");
    await template.writeAsync("d.bin", Buffer.from([0, 1, 2, 10]));
    await template.runGitAsync(["add", "."]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Base"]);
    return template;
  }

  public static async createAsync(template: RepositoryFixture, cleanUps: CleanUps): Promise<FileTextsReading> {
    const repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    return new FileTextsReading(repository, supervisor);
  }

  public foldersAsync(): Promise<RepositoryFolders> {
    this.folders ??= this.repositories.readAsync(this.repository.folder);
    return this.folders;
  }

  public async readAsync(file: string, staged: boolean, reader: FileTextsReader = new FileTextsReader(this.runner, AppDatabases.none),
    originalFile: string | null = null): Promise<JsonObject> {
    return (await reader.readAsync(await this.foldersAsync(), file, staged, undefined, originalFile)).toJson();
  }

  public async describeAsync(file: string, staged: boolean, originalFile: string | null = null, reader: FileTextsReader = new FileTextsReader(this.runner, AppDatabases.none)): Promise<JsonObject> {
    const folders = await this.foldersAsync();
    const { repository, ...texts } = (await reader.readDescribedAsync(folders, file, staged, undefined, originalFile)).toJson();
    assert.equal(repository, await RepositoryIdentity.ofAsync(folders));
    return texts;
  }
}
