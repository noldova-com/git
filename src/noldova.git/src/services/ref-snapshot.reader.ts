/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { randomUUID } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { IRuntimePartContext } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { IndexTree } from "../models/index-tree.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import { HooksOffReader } from "./hooks-off.reader.ts";
import { IndexCopies } from "./index-copies.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class RefSnapshotReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.writeOutputBytes, Resources.gitReadMilliseconds);
  private static readonly LINE_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly REFS: GitArguments = new GitArguments(Resources.snapshotRefsArguments);
  private static readonly BRANCH: GitArguments = new GitArguments(Resources.snapshotBranchArguments);
  private static readonly HEAD: GitArguments = new GitArguments(Resources.snapshotHeadArguments);
  private static readonly TREE: GitArguments = new GitArguments(Resources.writeTreeArguments);
  private static readonly SETTINGS: GitArguments = new GitArguments(Resources.snapshotSettingsArguments);
  private readonly runner: ProgramRunner;
  private readonly context: Pick<IRuntimePartContext, "getWorkFolderAsync">;
  private readonly hooks: HooksOffReader;

  public constructor(runner: ProgramRunner, context: Pick<IRuntimePartContext, "getWorkFolderAsync">) {
    this.runner = runner;
    this.context = context;
    this.hooks = new HooksOffReader(runner, context);
  }

  public async readAsync(folders: RepositoryFolders, withIndex: boolean, signal?: AbortSignal): Promise<RefSnapshot> {
    const [refs, { branch, head }, settings] = await Promise.all([
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.REFS, folders.top, RefSnapshotReader.LIMITS, signal)),
      this.readHeadAsync(folders, signal),
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.SETTINGS, folders.top, RefSnapshotReader.LIMITS, signal))
    ]);
    RefSnapshotReader.require(refs, 0, RefSnapshotReader.REFS);
    if (!settings.isTruncated)
      RefSnapshotReader.require(settings, Resources.configNotFoundExitCode, RefSnapshotReader.SETTINGS);
    const index = withIndex ? await this.readIndexAsync(folders, signal) : null;
    return new RefSnapshot(
      branch,
      head,
      RefSnapshotReader.refsOf(refs.output.toString(Resources.utf8Encoding)),
      index?.tree ?? null,
      settings.isTruncated ? null : settings.exit.code === 0 ? RefSnapshotReader.settingsOf(settings.output.toString(Resources.utf8Encoding)) : new Set(),
      index?.mark ?? null);
  }

  // The branch that is checked out, or null for none, and its commit, or null before the first.
  public async readHeadAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<Pick<RefSnapshot, "branch" | "head">> {
    const [branch, head] = await Promise.all([RefSnapshotReader.BRANCH, RefSnapshotReader.HEAD].map(async t => {
      const result = await this.runner.runAsync(ProgramRun.readGit(t, folders.top, RefSnapshotReader.LINE_LIMITS, signal));
      RefSnapshotReader.require(result, Resources.notSymbolicExitCode, t);
      return result.exit.code === 0 ? RefSnapshotReader.lineOf(result) : null;
    }));
    return { branch: branch?.slice(Resources.branchRefsPrefix.length) ?? null, head: head ?? null };
  }

  // The index's tree with the mark of the index it is of. Git writes the index as it writes the tree, so it gets a copy: the repository's own stays as it is, and its mark
  // tells later whether anyone else changed it. That write would run post-index-change, so every hook is off. An index whose hooks can't all be switched off, or that changes
  // while it is copied, is left unread, so the write still runs and only its undo is missing.
  private async readIndexAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<IndexTree | null> {
    const off = await this.hooks.readAsync(folders.top, signal);
    if (Object.isNull(off))
      return null;
    const mark = await IndexCopies.markAsync(folders.gitFolder);
    const folder = path.join(await this.context.getWorkFolderAsync(), Resources.indexCopiesFolder);
    const copy = path.join(folder, randomUUID());
    try {
      await mkdir(folder, { recursive: true, mode: Resources.privateFolderMode });
      // Git takes an index that is gone for an empty one, and so it takes a copy that isn't made.
      if (mark !== Resources.missingFingerprint)
        await copyFile(path.join(folders.gitFolder, Resources.indexFile), copy);
      if (!await IndexCopies.isStillAsync(folders.gitFolder, mark))
        return null;
      const tree = await this.runner.runAsync(
        ProgramRun.ownGit(RefSnapshotReader.TREE.withSettings(off), folders.top, folders.gitFolder, folders.commonGitFolder, RefSnapshotReader.LINE_LIMITS, signal).unlogged()
          .withIndex(copy));
      return new IndexTree(tree.exit.code === 0 ? RefSnapshotReader.lineOf(tree) : null, mark);
    } catch (error) {
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
    } finally {
      await IndexCopies.deleteAsync(`${copy}${Resources.lockExtension}`);
      await IndexCopies.deleteAsync(copy);
    }
  }

  private static require(result: ProgramResult, allowed: number, gitArguments: GitArguments): void {
    if (result.exit.code !== 0 && result.exit.code !== allowed)
      throw new GitFailedException(Resources.formatGitCommand(gitArguments.values), { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private static lineOf(result: ProgramResult): string {
    return result.output.toString(Resources.utf8Encoding).replace(Resources.lineEndPattern, "");
  }

  private static settingsOf(output: string): Set<string> {
    return new Set(output.split(Resources.lineEnd)
      .filter(t => t.startsWith(Resources.branchSettingsPrefix) && t.lastIndexOf(Resources.settingsKeySeparator) > Resources.branchSettingsPrefix.length)
      .map(t => t.slice(Resources.branchSettingsPrefix.length, t.lastIndexOf(Resources.settingsKeySeparator))));
  }

  private static refsOf(output: string): Map<string, string> {
    const refs = new Map<string, string>();
    for (const line of output.split(Resources.lineEnd)) {
      const end = line.indexOf(Resources.nulCharacter);
      if (end > 0)
        refs.set(line.slice(0, end), line.slice(end + 1));
    }
    return refs;
  }
}
