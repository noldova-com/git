/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { IRuntimePartContext } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefSnapshot } from "../models/ref-snapshot.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Resources } from "../resources.ts";
import { ConfiguredHooksReader } from "./configured-hooks.reader.ts";
import { FilePresence } from "./file-presence.ts";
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
  private readonly hooks: ConfiguredHooksReader;

  public constructor(runner: ProgramRunner, context: Pick<IRuntimePartContext, "getWorkFolderAsync">) {
    this.runner = runner;
    this.context = context;
    this.hooks = new ConfiguredHooksReader(runner);
  }

  public async readAsync(folders: RepositoryFolders, withIndex: boolean, signal?: AbortSignal): Promise<RefSnapshot> {
    const [refs, branch, head, settings] = await Promise.all([
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.REFS, folders.top, RefSnapshotReader.LIMITS, signal)),
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.BRANCH, folders.top, RefSnapshotReader.LINE_LIMITS, signal)),
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.HEAD, folders.top, RefSnapshotReader.LINE_LIMITS, signal)),
      this.runner.runAsync(ProgramRun.readGit(RefSnapshotReader.SETTINGS, folders.top, RefSnapshotReader.LIMITS, signal))
    ]);
    RefSnapshotReader.require(refs, 0, RefSnapshotReader.REFS);
    RefSnapshotReader.require(branch, Resources.notSymbolicExitCode, RefSnapshotReader.BRANCH);
    RefSnapshotReader.require(head, Resources.notSymbolicExitCode, RefSnapshotReader.HEAD);
    if (!settings.isTruncated)
      RefSnapshotReader.require(settings, Resources.configNotFoundExitCode, RefSnapshotReader.SETTINGS);
    const index = withIndex ? await this.readIndexAsync(folders, signal) : null;
    return new RefSnapshot(
      branch.exit.code === 0 ? RefSnapshotReader.lineOf(branch).slice(Resources.branchRefsPrefix.length) : null,
      head.exit.code === 0 ? RefSnapshotReader.lineOf(head) : null,
      RefSnapshotReader.refsOf(refs.output.toString(Resources.utf8Encoding)),
      index,
      settings.isTruncated ? null : settings.exit.code === 0 ? RefSnapshotReader.settingsOf(settings.output.toString(Resources.utf8Encoding)) : new Set());
  }

  // git writes the index as it writes the tree, which would run post-index-change, so every hook is off: those of the configuration one by one, those of a folder
  // by naming the module's own empty one. An index whose hooks can't all be switched off is left unread, so the write still runs and only its undo is missing.
  private async readIndexAsync(folders: RepositoryFolders, signal?: AbortSignal): Promise<string | null> {
    const off = (await this.hooks.readAsync(folders.top, signal))?.toOffOptions() ?? null;
    const noHooks = Object.isNull(off) ? null : await this.makeNoHooksAsync();
    if (Object.isNull(off) || Object.isNull(noHooks))
      return null;
    const gitArguments = RefSnapshotReader.TREE.withSettings([...off, Resources.configOption, Resources.formatSetting(Resources.hooksPathSetting, noHooks)]);
    const tree = await this.runner.runAsync(
      ProgramRun.ownGit(gitArguments, folders.top, folders.gitFolder, folders.commonGitFolder, RefSnapshotReader.LINE_LIMITS, signal).unlogged());
    return tree.exit.code === 0 ? RefSnapshotReader.lineOf(tree) : null;
  }

  // Makes the empty hooks folder, or answers null when the system can't.
  private async makeNoHooksAsync(): Promise<string | null> {
    try {
      const folder = path.join(await this.context.getWorkFolderAsync(), Resources.noHooksFolder);
      await mkdir(folder, { recursive: true });
      return folder;
    } catch (error) {
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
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
