/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileChange, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { LinesRefusedException } from "../exceptions/lines-refused.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { WholeFileDiff } from "../models/whole-file-diff.ts";
import { Resources } from "../resources.ts";
import { DiffParser } from "./diff.parser.ts";
import type { FilterOptionsReader } from "./filter-options.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class IndexPatcher {
  private static readonly CHANGES: readonly FileChange[] = [FileChange.Modified, FileChange.Renamed];
  private static readonly READ_LIMITS: ProgramLimits = new ProgramLimits(Resources.diffOutputBytes, Resources.gitReadMilliseconds);
  private static readonly WRITE_LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.indexWriteMilliseconds);
  private readonly runner: ProgramRunner;
  private readonly filters: FilterOptionsReader;
  private readonly path: string;

  public constructor(runner: ProgramRunner, filters: FilterOptionsReader, path: string) {
    this.runner = runner;
    this.filters = filters;
    this.path = path;
  }

  // The file's changes with its every other line as context, so git gives them as one hunk. Git tells a staged rename only by both its paths.
  public async readAsync(top: string, staged: boolean, signal?: AbortSignal, originalPath: string | null = null): Promise<WholeFileDiff> {
    const paths = Object.isNull(originalPath) ? [this.path] : [originalPath, this.path];
    const filters = await this.filters.readAsync(top, signal);
    const options = [...Resources.trackedDiffArguments, Resources.wholeFileContextOption, ...(staged ? [Resources.cachedOption] : [])];
    const read = ProgramRun.readGit(new GitArguments([...filters, ...options], [], paths), top, IndexPatcher.READ_LIMITS, signal);
    const result = await this.runner.runAsync(read);
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.diffCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    const files = DiffParser.parse(result.output, result.isTruncated).files;
    const file = files[0];
    if (files.length !== 1 || Object.isUndefined(file) || !IndexPatcher.CHANGES.includes(file.change) || file.binary || file.truncated || !Object.isNull(file.submodule)
      || !Object.isUndefined(file.pathBytes) || file.oldMode !== file.newMode)
      throw new LinesRefusedException(Resources.linesUnsupported);
    const hunk = result.output.subarray(result.output.indexOf(Resources.firstHunkMark, result.output.indexOf(Resources.patchStartMark)) + 1);
    const [, ...rows] = Array.from(hunk.toString(Resources.latin1Encoding).matchAll(Resources.gitLinePattern), t => t[0]);
    return new WholeFileDiff(rows, file.hunks.flatMap(t => t.lines));
  }

  public async applyAsync(folders: RepositoryFolders, hunk: Buffer, signal?: AbortSignal, look: () => Promise<void> = () => Promise.resolve()): Promise<void> {
    const options = new GitArguments([...Resources.applyCachedArguments, Resources.standardInput]);
    const run = ProgramRun.writeGit(options, folders.top, folders.gitFolder, folders.commonGitFolder, IndexPatcher.WRITE_LIMITS, signal);
    const result = await this.runner.runAsync(run.withInput(this.patchOf(hunk)).after(look));
    if (result.exit.code !== 0)
      throw new GitFailedException(Resources.applyCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private patchOf(hunk: Buffer): Buffer {
    const name = Buffer.from(this.path, Resources.utf8Encoding);
    const [oldName, newName] = [DiffParser.quote(Resources.oldPathPrefix, name), DiffParser.quote(Resources.newPathPrefix, name)];
    const end = Buffer.from(Resources.lineEnd);
    return Buffer.concat([
      Buffer.from(Resources.diffHeader), oldName, Buffer.from(Resources.wordSeparator), newName, end,
      Buffer.from(Resources.oldFileMark), oldName, end, Buffer.from(Resources.newFileMark), newName, end,
      hunk
    ]);
  }
}
