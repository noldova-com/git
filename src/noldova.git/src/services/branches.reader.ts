/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { GitBranches, GitBranchParams, GitBranchTip, GitBranchTrack, GitMergedBranches, GitRemoteTracks, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { UnreadableOutputException } from "../exceptions/unreadable-output.exception.ts";
import { BranchHead } from "../models/branch-head.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { GitVersionReader } from "./git-version.reader.ts";
import { LogReader } from "./log.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class BranchesReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.branchesReadBytes, Resources.gitReadMilliseconds);
  private static readonly HEADS: GitArguments = new GitArguments(Resources.branchHeadsArguments);
  private static readonly CURRENT: GitArguments = new GitArguments(Resources.currentBranchArguments);
  private static readonly REMOTES: GitArguments = new GitArguments(Resources.remotesArguments);
  private static readonly REMOTE_HEADS: GitArguments = new GitArguments(Resources.remoteHeadsArguments);
  private static readonly HEAD_COMMIT: GitArguments = new GitArguments(Resources.headCommitCheckArguments);
  private static readonly REMOTE_TRACKS: GitArguments = new GitArguments(Resources.remoteTracksArguments);
  private static readonly NO_TRACKS: GitRemoteTracks = new GitRemoteTracks([]);
  private readonly runner: ProgramRunner;
  private readonly versions: GitVersionReader;

  public constructor(runner: ProgramRunner, versions: GitVersionReader) {
    this.runner = runner;
    this.versions = versions;
  }

  public async readAsync(top: string, signal?: AbortSignal): Promise<GitBranches> {
    const [headRefs, current, remotes, remoteHeads] = await Promise.all([
      this.runAsync(BranchesReader.HEADS, top, Resources.forEachRefCommand, signal),
      this.runner.runAsync(ProgramRun.readGit(BranchesReader.CURRENT, top, BranchesReader.LIMITS, signal)),
      this.runAsync(BranchesReader.REMOTES, top, Resources.remoteCommand, signal),
      this.runAsync(BranchesReader.REMOTE_HEADS, top, Resources.forEachRefCommand, signal)
    ]);
    if (current.exit.code !== 0 && current.exit.code !== Resources.notSymbolicExitCode)
      throw BranchesReader.failure(Resources.symbolicRefCommand, current.errors);
    const heads: readonly BranchHead[] = BranchesReader.refsOf(headRefs, Resources.branchRefsPrefix).map(t => BranchHead.parse(t));
    const remoteNames: readonly string[] = BranchesReader.remotesOf(remotes);
    const remoteBranches = BranchesReader.remoteHeadsOf(remoteHeads).filter(t => BranchesReader.isRemoteBranch(t.name, remoteNames));
    return new GitBranches(current.exit.code === 0 ? BranchesReader.branchOf(current.output.toString(Resources.utf8Encoding).trim()) : null,
      heads.map(t => t.name),
      remoteNames,
      remoteBranches.map(t => t.name),
      heads.map(t => new GitBranchTrack(t.name, BranchesReader.countOf(t.track, Resources.aheadPattern), BranchesReader.countOf(t.track, Resources.behindPattern)))
        .filter(t => t.ahead > 0 || t.behind > 0),
      heads.map(t => BranchesReader.tipOf(t)),
      undefined,
      remoteBranches.filter(t => t.seconds.length > 0).map(t => BranchesReader.tipOf(t)));
  }

  public async readMergedAsync(top: string, signal?: AbortSignal): Promise<GitMergedBranches> {
    const [remotes, remoteHeads] = await Promise.all([
      this.runAsync(BranchesReader.REMOTES, top, Resources.remoteCommand, signal),
      this.runAsync(BranchesReader.REMOTE_HEADS, top, Resources.forEachRefCommand, signal)
    ]);
    const heads: ReadonlySet<string> = new Set(BranchesReader.remoteHeadsOf(remoteHeads).map(t => t.name));
    const remote: string | undefined = remotes.split(Resources.linePattern)
      .find(t => GitBranchParams.isBranchName(t) && heads.has(`${t}${Resources.remoteHeadSuffix}`));
    if (Object.isUndefined(remote))
      return new GitMergedBranches(null, []);
    const ref: string = Resources.formatRemoteHeadRef(remote);
    const [base, merged] = await Promise.all([
      this.runner.runAsync(ProgramRun.readGit(new GitArguments([...Resources.defaultBranchArguments, ref]), top, BranchesReader.LIMITS, signal)),
      this.runAsync(new GitArguments(Resources.formatMergedBranchesArguments(ref)), top, Resources.forEachRefCommand, signal)
    ]);
    if (base.exit.code !== 0 && base.exit.code !== Resources.notSymbolicExitCode)
      throw BranchesReader.failure(Resources.symbolicRefCommand, base.errors);
    const name: string = base.exit.code === 0 ? base.output.toString(Resources.utf8Encoding).trim() : `${remote}${Resources.remoteHeadSuffix}`;
    return new GitMergedBranches(name, BranchesReader.refsOf(merged, Resources.branchRefsPrefix));
  }

  public async readRemoteTracksAsync(top: string, signal?: AbortSignal): Promise<GitRemoteTracks> {
    if (!await this.versions.atLeastAsync(top, Resources.aheadBehindVersion))
      return BranchesReader.NO_TRACKS;
    const head = await this.runner.runAsync(ProgramRun.readGit(BranchesReader.HEAD_COMMIT, top, BranchesReader.LIMITS, signal));
    if (head.exit.code === Resources.noCommitExitCode)
      return BranchesReader.NO_TRACKS;
    if (head.exit.code !== 0)
      throw BranchesReader.failure(Resources.revParseCommand, head.errors);
    const [tracks, remotes] = await Promise.all([
      this.runAsync(BranchesReader.REMOTE_TRACKS, top, Resources.forEachRefCommand, signal),
      this.runAsync(BranchesReader.REMOTES, top, Resources.remoteCommand, signal)
    ]);
    const remoteNames: readonly string[] = BranchesReader.remotesOf(remotes);
    const records: readonly string[] = tracks.split(Resources.recordSeparator).map(t => t.trim()).filter(t => t.length > 0);
    return new GitRemoteTracks(records.flatMap(t => BranchesReader.remoteTrackOf(t))
      .filter(t => BranchesReader.isRemoteBranch(t.branch, remoteNames) && (t.ahead > 0 || t.behind > 0)));
  }

  private async runAsync(gitArguments: GitArguments, top: string, command: string, signal?: AbortSignal): Promise<string> {
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, BranchesReader.LIMITS, signal));
    if (result.exit.code !== 0)
      throw BranchesReader.failure(command, result.errors);
    if (result.isTruncated)
      throw new UnreadableOutputException(command, Resources.refsPart);
    return result.output.toString(Resources.utf8Encoding);
  }

  private static failure(command: string, errors: Buffer): GitFailedException {
    return new GitFailedException(command, { text: errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private static remotesOf(output: string): string[] {
    return output.split(Resources.linePattern).filter(t => t.length > 0);
  }

  private static isRemoteBranch(name: string, remotes: readonly string[]): boolean {
    return GitBranchParams.isBranchName(name) && !remotes.some(t => name === `${t}${Resources.remoteHeadSuffix}`);
  }

  private static refsOf(output: string, prefix: string): string[] {
    return output.split(Resources.recordSeparator).map(t => t.trim()).filter(t => t.startsWith(prefix)).map(t => t.slice(prefix.length))
      .filter(t => t.length > 0);
  }

  // Each remote's branch; one that names no commit, which git allows there, has no date.
  private static remoteHeadsOf(output: string): readonly BranchHead[] {
    return BranchesReader.refsOf(output, Resources.remoteRefsPrefix).map(t => BranchHead.parse(t));
  }

  private static tipOf(head: BranchHead): GitBranchTip {
    return new GitBranchTip(head.name, head.id, LogReader.dateOf(head.committedAt, head.seconds));
  }

  private static remoteTrackOf(record: string): readonly GitBranchTrack[] {
    const [, branch, ahead, behind] = Resources.remoteTrackPattern.exec(record) ?? [];
    if (Object.isUndefined(branch))
      throw new UnreadableOutputException(Resources.forEachRefCommand, Resources.refsPart);
    return Object.isUndefined(ahead) ? [] : [new GitBranchTrack(branch, Number(ahead), Number(behind))];
  }

  private static countOf(track: string, pattern: RegExp): number {
    return Number(pattern.exec(track)?.[1] ?? 0);
  }

  private static branchOf(ref: string): string | null {
    const branch = ref.startsWith(Resources.branchRefsPrefix) ? ref.slice(Resources.branchRefsPrefix.length) : "";
    return branch.length === 0 ? null : branch;
  }
}
