/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import type { FileCopier } from "../../src/services/file-copier.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import type { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { SaveFileWriter } from "../../src/services/save-file.writer.ts";
import type { RepositoryFixture } from "./repository.fixture.ts";

export class FileSaving {
  public static readonly bom: Buffer = Buffer.from([0xef, 0xbb, 0xbf]);

  private readonly repository: RepositoryFixture;
  private readonly repositories: RepositoryReader;

  public copier: FileCopier;

  public constructor(repository: RepositoryFixture, runner: ProgramRunner, copier: FileCopier) {
    this.repository = repository;
    this.copier = copier;
    this.repositories = new RepositoryReader(runner, new GitVersionReader(runner));
  }

  public static isRefused(type: abstract new (...values: never[]) => Error): (error: unknown) => boolean {
    return error => error instanceof type;
  }

  public async canLinkFilesAsync(): Promise<boolean> {
    const probe = path.join(this.repository.root, "probe.txt");
    await writeFile(probe, "");
    try {
      await symlink(probe, `${probe}.link`, "file");
      return true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EPERM")
        return false;
      throw error;
    }
  }

  public foldersAsync(): Promise<RepositoryFolders> {
    return this.repositories.readAsync(this.repository.folder);
  }

  public async saveAsync(file: string, text: string, expected: string, folders?: RepositoryFolders): Promise<void> {
    await new SaveFileWriter(this.copier, file, text, expected).runAsync(folders ?? await this.foldersAsync());
  }

  // Every folder a save made in the git folder and left there.
  public async leftAsync(): Promise<readonly string[]> {
    const names = await readdir(this.repository.gitFolder);
    return names.filter(t => t.startsWith("noldova-")).map(t => path.join(this.repository.gitFolder, t));
  }

  // Every file in those folders.
  public async keptAsync(): Promise<readonly string[]> {
    const entries = await Promise.all((await this.leftAsync()).map(t => readdir(t, { recursive: true, withFileTypes: true })));
    return entries.flat().filter(t => t.isFile()).map(t => path.join(t.parentPath, t.name));
  }

  public bytesAsync(file: string): Promise<Buffer> {
    return readFile(path.join(this.repository.folder, file));
  }

  public async textAsync(file: string): Promise<string> {
    return (await this.bytesAsync(file)).toString("utf8");
  }
}
