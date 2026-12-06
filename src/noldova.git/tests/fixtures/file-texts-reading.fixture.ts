/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import type { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import type { RepositoryFixture } from "./repository.fixture.ts";

export class FileTextsReading {
  private readonly repository: RepositoryFixture;
  private readonly runner: ProgramRunner;
  private readonly repositories: RepositoryReader;

  public constructor(repository: RepositoryFixture, runner: ProgramRunner) {
    this.repository = repository;
    this.runner = runner;
    this.repositories = new RepositoryReader(runner, new GitVersionReader(runner));
  }

  public foldersAsync(): Promise<RepositoryFolders> {
    return this.repositories.readAsync(this.repository.folder);
  }

  public async readAsync(file: string, staged: boolean, reader: FileTextsReader = new FileTextsReader(this.runner)): Promise<JsonObject> {
    return (await reader.readAsync(await this.foldersAsync(), file, staged)).toJson();
  }
}
