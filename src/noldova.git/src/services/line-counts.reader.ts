/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { lstat, open } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { FileState, LineCounts, StatusEntry, UntrustedSource } from "@noldova/git.protocol";

import { ContentMissingException } from "../exceptions/content-missing.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { UnreadableOutputException } from "../exceptions/unreadable-output.exception.ts";
import { ByteOrderMarkChange } from "../models/byte-order-mark-change.ts";
import { DatabaseFiles } from "../models/database-files.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { GitPath } from "../models/git-path.ts";
import { LimitedMap } from "../models/limited-map.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { ReadBudget } from "../models/read-budget.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { Required } from "../models/required.ts";
import { UntrackedFile } from "../models/untracked-file.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { DiffParser } from "./diff.parser.ts";
import { FilePresence } from "./file-presence.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class LineCountsReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.listOutputBytes, Resources.gitReadMilliseconds);
  private static readonly INDEX: GitArguments = new GitArguments([...Resources.numstatArguments, Resources.cachedOption, Resources.findRenamesOption]);
  private static readonly WORKTREE: GitArguments = new GitArguments([...Resources.numstatArguments, Resources.noRenamesOption]);
  private static readonly CHANGED_LINES: GitArguments = new GitArguments([...Resources.changedLinesDiffArguments, Resources.ignoredReturnsOption]);
  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;

  public constructor(runner: ProgramRunner, databases: AppDatabases) {
    this.runner = runner;
    this.databases = databases;
  }

  public async countAsync(folders: RepositoryFolders, entries: readonly StatusEntry[], filters: readonly string[], signal?: AbortSignal): Promise<StatusEntry[]> {
    const hasIndex = entries.some(t => LineCountsReader.isCounted(t.index));
    const hasWorktree = entries.some(t => LineCountsReader.isCounted(t.worktree));
    const [index, worktree, untracked] = await Promise.all([
      hasIndex ? this.readSideAsync(folders, entries, true, filters, signal) : new Map<string, LineCounts | null>(),
      hasWorktree ? this.readSideAsync(folders, entries, false, filters, signal) : new Map<string, LineCounts | null>(),
      this.countUntrackedAsync(folders.top, entries)
    ]);
    const counted: StatusEntry[] = [];
    for (const entry of entries) {
      const key = GitPath.keyOf(entry.path, entry.pathBytes);
      const isUntracked = entry.worktree === FileState.Untracked;
      const worktreeCounts = isUntracked
        ? untracked.get(entry) ?? null
        : LineCountsReader.isCounted(entry.worktree) ? worktree.get(key) ?? null : null;
      const indexCounts = !isUntracked && LineCountsReader.isCounted(entry.index) ? index.get(key) ?? null : null;
      counted.push(new StatusEntry(entry.path, entry.pathBytes, entry.originalPath, entry.originalPathBytes, entry.index, entry.worktree, entry.conflict,
        entry.submodule, indexCounts, worktreeCounts, undefined, entry.indexExecutable, entry.worktreeExecutable));
    }

    return counted;
  }

  // Each file's counts by its path's key, so a path that isn't UTF-8 never takes the counts of another that reads the same.
  public static parse(output: Buffer): Map<string, LineCounts | null> {
    const counts = new Map<string, LineCounts | null>();
    const records = LineCountsReader.split(output);
    for (let index = 0; index < records.length; index++) {
      const record = Required.at(records, index, Resources.numstatCommand, Resources.lineCountsPart);
      const first = record.indexOf(Resources.tab);
      const second = first < 0 ? -1 : record.indexOf(Resources.tab, first + 1);
      if (second < 0)
        throw LineCountsReader.unreadable();
      const isMoved = second + 1 === record.length;
      const target = isMoved ? records[index + 2] : record.subarray(second + 1);
      if (Object.isUndefined(target))
        throw LineCountsReader.unreadable();
      if (isMoved)
        index += 2;
      const file = GitPath.fromBytes(target);
      counts.set(GitPath.keyOf(file.text, file.bytes), LineCountsReader.toCounts(record.toString(Resources.latin1Encoding, 0, first), record.toString(Resources.latin1Encoding, first + 1, second)));
    }
    return counts;
  }

  private static isCounted(state: FileState): boolean {
    return state !== FileState.Unmodified && state !== FileState.Untracked && state !== FileState.Ignored;
  }

  private static toCounts(added: string, removed: string): LineCounts | null {
    if (added === Resources.binaryCount && removed === Resources.binaryCount)
      return null;
    if (!Resources.countPattern.test(added) || !Resources.countPattern.test(removed))
      throw LineCountsReader.unreadable();
    return new LineCounts(Number(added), Number(removed));
  }

  private static split(output: Buffer): Buffer[] {
    const records: Buffer[] = [];
    let start = 0;
    while (start < output.length) {
      const end = output.indexOf(Resources.nulByte, start);
      records.push(output.subarray(start, end < 0 ? output.length : end));
      start = end < 0 ? output.length : end + 1;
    }
    return records;
  }

  private async countUntrackedAsync(top: string, entries: readonly StatusEntry[]): Promise<Map<StatusEntry, LineCounts | null>> {
    const files = entries.filter(t => t.worktree === FileState.Untracked && Object.isUndefined(t.pathBytes)).map(t => new UntrackedFile(t, path.join(top, t.path), null));
    const databases = files.length === 0 ? DatabaseFiles.none : await this.databases.listAsync();
    const sized = await LimitedMap.mapAsync(files, Resources.filesReadAtOnce, async t => t.withSize(await LineCountsReader.sizeAsync(t.file, databases)));
    const budget = new ReadBudget(Resources.lineCountTotalBytes);
    const allowed = sized.map(t => LineCountsReader.allow(t, budget));
    const counted = await LimitedMap.mapAsync(allowed, Resources.filesReadAtOnce,
      async t => Object.isNull(t.size) ? t : t.withCounts(await LineCountsReader.countFileAsync(t.file, t.size)));
    const counts = new Map<StatusEntry, LineCounts | null>();
    for (const file of counted)
      counts.set(file.entry, file.counts);

    return counts;
  }

  // Gives the file its size from what is left of the budget, in the status's order, or no size when it is past the limits, so the counts never depend on
  // which read finished first.
  private static allow(file: UntrackedFile, budget: ReadBudget): UntrackedFile {
    if (Object.isNull(file.size) || file.size > Math.min(Resources.lineCountFileBytes, budget.remainingBytes))
      return file.withSize(null);
    budget.remainingBytes -= file.size;

    return file;
  }

  private static async sizeAsync(file: string, databases: DatabaseFiles): Promise<number | null> {
    try {
      const stats = await lstat(file, { bigint: true });

      return stats.isFile() && !databases.includes(stats) ? Number(stats.size) : null;
    } catch (error) {
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
    }
  }

  private static async countFileAsync(file: string, limit: number): Promise<LineCounts | null> {
    try {
      const content: Buffer | null = await LineCountsReader.readCappedAsync(file, limit);
      if (Object.isNull(content) || content.includes(Resources.nulByte))
        return null;
      let lines = 0;
      for (const byte of content)
        if (byte === Resources.lineEndByte)
          lines++;

      return new LineCounts(content.length > 0 && content[content.length - 1] !== Resources.lineEndByte ? lines + 1 : lines, 0);
    } catch (error) {
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
    }
  }

  private static async readCappedAsync(file: string, limit: number): Promise<Buffer | null> {
    const handle = await open(file, Resources.unwaitingReadFlags);
    try {
      const stats = await handle.stat();
      if (!stats.isFile() || stats.size > limit)
        return null;
      const buffer = Buffer.alloc(stats.size);
      const { bytesRead } = await handle.read(buffer, 0, stats.size, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  // One side's counts, first as git counts them, then without the lines that differ only in their line ending, which takes a second count only when a file has both
  // added and removed lines. Among many files one nearly always has, and a count can take seconds, so then both run at once.
  private async readSideAsync(folders: RepositoryFolders, entries: readonly StatusEntry[], staged: boolean, filters: readonly string[], signal?: AbortSignal)
    : Promise<Map<string, LineCounts | null>> {
    const gitArguments = (staged ? LineCountsReader.INDEX : LineCountsReader.WORKTREE).withSettings(filters);
    const countKeptAsync = (): Promise<Map<string, LineCounts | null> | null> => this.readAsync(folders, gitArguments.withOption(Resources.ignoredReturnsOption), signal);
    const isMany = entries.length >= Resources.bothCountsFiles;
    const [counts, early] = await Promise.all([this.readAsync(folders, gitArguments, signal), isMany ? countKeptAsync() : null]);
    if (Object.isNull(counts))
      return new Map<string, LineCounts | null>();
    if ([...counts.values()].some(t => LineCountsReader.isReplacing(t))) {
      const kept = isMany ? early : await countKeptAsync();
      if (Object.isNull(kept))
        return counts;
      LineCountsReader.leaveOutLineEnds(counts, kept);
    }
    await this.addMarksAsync(folders, entries, counts, staged, filters, signal);

    return counts;
  }

  private static leaveOutLineEnds(counts: Map<string, LineCounts | null>, kept: ReadonlyMap<string, LineCounts | null>): void {
    for (const [file, count] of counts) {
      // Git leaves out a file whose other lines are all the same.
      const own = kept.get(file) ?? new LineCounts(0, 0);
      if (LineCountsReader.isReplacing(count) && (own.added !== count.added || own.removed !== count.removed))
        counts.set(file, new LineCounts(own.added, own.removed, undefined, true));
    }
  }

  private static isReplacing(counts: LineCounts | null): counts is LineCounts {
    return !Object.isNull(counts) && counts.added > 0 && counts.removed > 0;
  }

  // Whether a byte order mark can be all that changed: it changes the first line alone, or gives an empty file its only line, which a new or a deleted file has too.
  private static mayBeMark(counts: LineCounts | null | undefined, state: FileState): boolean {
    if (Object.isUndefined(counts) || Object.isNull(counts))
      return false;

    return (counts.added === 1 && counts.removed === 1) || (counts.added + counts.removed === 1 && state === FileState.Modified);
  }

  // Reads the one changed line of each file that has no more.
  private async addMarksAsync(folders: RepositoryFolders, entries: readonly StatusEntry[], counts: Map<string, LineCounts | null>, staged: boolean,
    filters: readonly string[], signal?: AbortSignal): Promise<void> {
    const checked = entries.filter(t => LineCountsReader.mayBeMark(counts.get(t.path), staged ? t.index : t.worktree)
      && Object.isUndefined(t.pathBytes) && Object.isUndefined(t.originalPathBytes)).slice(0, Resources.markCheckFiles);
    const gitArguments = (staged ? LineCountsReader.CHANGED_LINES.withOption(Resources.cachedOption) : LineCountsReader.CHANGED_LINES).withSettings(filters);
    const marked = await LimitedMap.mapAsync(LineCountsReader.batchesOf(checked), Resources.markChecksAtOnce,
      paths => this.markedAsync(folders, gitArguments.withPaths(paths), signal));
    for (const [file, change] of marked.flatMap(t => [...t]))
      counts.set(file, new LineCounts(0, 0, undefined, change.lineEnds || counts.get(file)?.lineEnds === true, true));
  }

  // A file put back since it was counted is listed without its lines, which reads as an incomplete diff; its counts stay until the next status.
  private async markedAsync(folders: RepositoryFolders, gitArguments: GitArguments, signal?: AbortSignal): Promise<ReadonlyMap<string, ByteOrderMarkChange>> {
    try {
      const result = await this.runAsync(folders, gitArguments, Resources.diffCommand, signal);
      const files = Object.isNull(result) ? [] : DiffParser.parse(result.output, result.isTruncated, Resources.latin1Encoding).files;
      const changes = new Map<string, ByteOrderMarkChange>();
      for (const file of files) {
        const change = ByteOrderMarkChange.of(file);
        if (!Object.isNull(change))
          changes.set(file.path, change);
      }

      return changes;
    } catch (error) {
      if (error instanceof UnreadableOutputException)
        return new Map<string, ByteOrderMarkChange>();
      throw error;
    }
  }

  // The files' paths, a rename's old one too so git still finds it, split so no command line gets too long.
  private static batchesOf(entries: readonly StatusEntry[]): readonly (readonly string[])[] {
    const batches: string[][] = [];
    let left = 0;
    for (const entry of entries) {
      const paths = Object.isNull(entry.originalPath) ? [entry.path] : [entry.path, entry.originalPath];
      const length = paths.join(Resources.wordSeparator).length;
      if (length > left) {
        batches.push([]);
        left = Resources.markCheckBatchCharacters;
      }
      batches.at(-1)?.push(...paths);
      left -= length;
    }
    return batches;
  }

  private async readAsync(folders: RepositoryFolders, gitArguments: GitArguments, signal?: AbortSignal): Promise<Map<string, LineCounts | null> | null> {
    const result = await this.runAsync(folders, gitArguments, Resources.numstatCommand, signal);
    return Object.isNull(result) || result.isTruncated ? null : LineCountsReader.parse(result.output);
  }

  // Contents a partial clone left out leave the lines uncounted, as a list cut at its limit does.
  private async runAsync(folders: RepositoryFolders, gitArguments: GitArguments, command: string, signal?: AbortSignal): Promise<ProgramResult | null> {
    const result = await this.runner.indexCopies.readAsync(folders.gitFolder,
      indexFile => this.runner.runAsync(ProgramRun.readGit(gitArguments, folders.top, LineCountsReader.LIMITS, signal).withIndex(indexFile))).catch((error: unknown) => {
      if (error instanceof ContentMissingException)
        return null;
      throw error;
    });
    if (!Object.isNull(result) && result.exit.code !== 0)
      throw new GitFailedException(command, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result;
  }

  private static unreadable(): UnreadableOutputException {
    return new UnreadableOutputException(Resources.numstatCommand, Resources.lineCountsPart);
  }
}
