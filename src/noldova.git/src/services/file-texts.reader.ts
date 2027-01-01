/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readFile } from "node:fs/promises";

import "@noldova/context.core";
import { type DiffFile, GitFileTexts, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { FileSides } from "../models/file-sides.ts";
import { FileText } from "../models/file-text.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { IndexSide } from "../models/index-side.ts";
import { LineEndChanges } from "../models/line-end-changes.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { TreeEntry } from "../models/tree-entry.ts";
import { WorktreeText } from "../models/worktree-text.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { BlobReader } from "./blob.reader.ts";
import { ContentLoader } from "./content-loader.ts";
import { DiffParser } from "./diff.parser.ts";
import { FilePresence } from "./file-presence.ts";
import { FilterOptionsReader } from "./filter-options.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { RepositoryIdentity } from "./repository-identity.ts";
import { WorktreeFile } from "./worktree-file.ts";

export class FileTextsReader {
  private static readonly LIST_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly BLOB_LIMITS: ProgramLimits = new ProgramLimits(Resources.fileTextBytes, Resources.gitReadMilliseconds);
  private static readonly DIFF_LIMITS: ProgramLimits = new ProgramLimits(Resources.diffOutputBytes, Resources.gitReadMilliseconds);
  private static readonly CHANGED_LINES: GitArguments = new GitArguments(Resources.changedLinesDiffArguments);
  private static readonly HEAD_CHECK: GitArguments = new GitArguments(Resources.headCommitCheckArguments);

  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;
  private readonly blobs: BlobReader;
  private readonly loader: ContentLoader;
  private readonly filters: FilterOptionsReader;

  public constructor(runner: ProgramRunner, databases: AppDatabases) {
    this.runner = runner;
    this.databases = databases;
    this.blobs = new BlobReader(runner, FileTextsReader.BLOB_LIMITS);
    this.loader = new ContentLoader(runner);
    this.filters = new FilterOptionsReader(runner);
  }

  public async readAsync(folders: RepositoryFolders, file: string, staged: boolean, signal?: AbortSignal,
    originalFile: string | null = null): Promise<GitFileTexts> {
    const sides = await this.readSidesAsync(folders, file, staged, signal, originalFile);
    return FileTextsReader.textsOf(file, sides, null, null);
  }

  // Reads the texts as readAsync does, and what changed that they don't show: their line endings and their byte order mark. The answer names the
  // repository, so that what the person does with the texts stays in it.
  public async readDescribedAsync(folders: RepositoryFolders, file: string, staged: boolean, signal?: AbortSignal,
    originalFile: string | null = null): Promise<GitFileTexts> {
    const repository = await RepositoryIdentity.ofAsync(folders);
    const sides = await this.readSidesAsync(folders, file, staged, signal, originalFile);
    return FileTextsReader.textsOf(file, sides, sides.mayChangeLineEnds || sides.isMarkAlone ? await this.changeAsync(folders.top, file, staged, originalFile, signal) : null,
      repository);
  }

  public async readSidesAsync(folders: RepositoryFolders, file: string, staged: boolean, signal?: AbortSignal, originalFile: string | null = null): Promise<FileSides> {
    if (staged) {
      const [original, index] = await Promise.all([this.headTextAsync(folders.top, originalFile ?? file, signal), this.indexSideAsync(folders.top, file, originalFile, signal)]);
      return new FileSides(original, index.text, false, index.isMissing, index.hasOthers);
    }
    const [index, worktree] = await Promise.all([this.indexSideAsync(folders.top, file, null, signal), this.worktreeTextAsync(folders, file)]);
    return new FileSides(index.text, worktree.text, worktree.missing, false, index.hasOthers);
  }

  // The worktree's text has the line endings on the disk, which git may convert, so its own diff tells whether they changed, and whether an empty side exists.
  private async changeAsync(top: string, file: string, staged: boolean, originalFile: string | null, signal?: AbortSignal): Promise<DiffFile | null> {
    const gitArguments = (staged ? FileTextsReader.CHANGED_LINES.withOption(Resources.cachedOption) : FileTextsReader.CHANGED_LINES)
      .withSettings(await this.filters.readAsync(top, signal)).withPaths(Object.isNull(originalFile) ? [file] : [file, originalFile]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, FileTextsReader.DIFF_LIMITS, signal));
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.diffCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return DiffParser.parse(result.output, result.isTruncated).files.find(t => t.path === file) ?? null;
  }

  // Loads the contents a partial clone left out of the sides of a file that git keeps, also where they are the same and a diff compares nothing.
  public async loadAsync(top: string, file: string, staged: boolean, signal?: AbortSignal, originalFile: string | null = null): Promise<void> {
    const index = await this.loader.runAsync(new GitArguments(Resources.indexEntryArguments).withPaths([file]), top, signal);
    const entries = [FileTextsReader.entryOf(index, Resources.indexEntryPattern, file)];
    if (staged && await this.hasHeadAsync(top, signal)) {
      const original = originalFile ?? file;
      const head = await this.loader.runAsync(new GitArguments(Resources.headEntryArguments).withPaths([original]), top, signal);
      entries.push(FileTextsReader.entryOf(head, Resources.headEntryPattern, original));
    }
    const ids = entries.filter(t => !Object.isNull(t)).filter(t => Resources.textModes.includes(t.mode)).map(t => t.id);
    for (const id of new Set(ids))
      await this.loader.runAsync(new GitArguments(Resources.blobArguments).withRevisions([id]), top, signal);
  }

  private static textsOf(file: string, sides: FileSides, change: DiffFile | null, repository: string | null): GitFileTexts {
    const { original, modified, missing, stagedMissing } = sides;
    if (Object.isNull(original) || Object.isNull(modified))
      return new GitFileTexts(file, "", "", true, missing, undefined, null, null, repository, stagedMissing);
    return new GitFileTexts(file, FileText.withoutBom(original), FileText.withoutBom(modified), false, missing, undefined,
      LineEndChanges.of(change?.hunks ?? []), sides.addedMarkIn(change?.change ?? null), repository, stagedMissing);
  }

  private async indexSideAsync(top: string, file: string, originalFile: string | null, signal?: AbortSignal): Promise<IndexSide> {
    const paths = Object.isNull(originalFile) ? [file] : [file, originalFile];
    const result = await this.runGitAsync(top, new GitArguments(Resources.indexEntryArguments).withPaths(paths), Resources.lsFilesCommand, signal);
    const entries = result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter).flatMap(t => {
      const match = Resources.indexStagePattern.exec(t);
      return Object.isNull(match) ? [] : [{ stage: match[1], path: match[2] }];
    });
    return new IndexSide(await this.textAsync(top, FileTextsReader.entryOf(result, Resources.indexEntryPattern, file), signal),
      entries.every(t => t.path !== file), entries.some(t => t.path !== file || t.stage !== Resources.mergedStage));
  }

  private async headTextAsync(top: string, file: string, signal?: AbortSignal): Promise<string | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(new GitArguments(Resources.headEntryArguments).withPaths([file]), top,
      FileTextsReader.LIST_LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated) {
      if (!result.isTruncated && !await this.hasHeadAsync(top, signal))
        return "";
      throw new GitFailedException(Resources.lsTreeCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    }
    return await this.textAsync(top, FileTextsReader.entryOf(result, Resources.headEntryPattern, file), signal);
  }

  private async hasHeadAsync(top: string, signal?: AbortSignal): Promise<boolean> {
    const result = await this.runner.runAsync(ProgramRun.readGit(FileTextsReader.HEAD_CHECK, top, FileTextsReader.LIST_LIMITS, signal));
    // Any answer but that there is none leaves it there, so what couldn't be read never passes for an empty file.
    return result.exit.code !== Resources.noCommitExitCode;
  }

  private async textAsync(top: string, entry: TreeEntry | null, signal?: AbortSignal): Promise<string | null> {
    if (Object.isNull(entry))
      return "";
    if (!Resources.textModes.includes(entry.mode))
      return null;
    return await this.blobs.readTextAsync(top, entry.id, signal);
  }

  private async runGitAsync(top: string, gitArguments: GitArguments, command: string, signal?: AbortSignal): Promise<ProgramResult> {
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, FileTextsReader.LIST_LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(command, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result;
  }

  private static entryOf(result: ProgramResult, pattern: RegExp, file: string): TreeEntry | null {
    for (const record of result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter)) {
      const match = pattern.exec(record);
      if (!Object.isUndefined(match?.[1]) && !Object.isUndefined(match[2]) && match[3] === file)
        return new TreeEntry(match[1], match[2]);
    }
    return null;
  }

  private async worktreeTextAsync(folders: RepositoryFolders, name: string): Promise<WorktreeText> {
    let file: string;
    try {
      file = await WorktreeFile.targetAsync(folders, name);
    } catch (error) {
      if (FilePresence.isGone(error))
        return new WorktreeText("", true);
      throw error;
    }
    const stats = await FilePresence.entryAsync(file);
    if (Object.isNull(stats))
      return new WorktreeText("", true);
    if (!stats.isFile() || stats.size > Resources.fileTextBytes || await this.databases.includesAsync(file))
      return new WorktreeText(null, false);
    try {
      return new WorktreeText(FileText.decode(await readFile(file)), false);
    } catch (error) {
      if (FilePresence.isGone(error))
        return new WorktreeText("", true);
      throw error;
    }
  }
}
