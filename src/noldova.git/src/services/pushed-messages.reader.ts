/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { PushedCommit } from "../models/pushed-commit.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class PushedMessagesReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.pushedMessagesOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, remote: string, branch: string, commit: string, previous: string | null, signal?: AbortSignal): Promise<readonly string[] | null> {
    const others = Resources.formatOtherRemoteBranches(remote, branch);
    if (previous !== null && !await this.isHeldAsync(top, previous, signal))
      return null;
    const brought = await this.commitsAsync(top, others, commit, previous, signal);
    if (previous === null || brought === null || brought.length === 0)
      return brought?.map(t => t.message) ?? null;
    const lost = await this.commitsAsync(top, [], previous, commit, signal);
    const copied = new Set(lost?.map(t => t.content));
    return brought.filter(t => !copied.has(t.content)).map(t => t.message);
  }

  private async commitsAsync(top: string, others: readonly string[], commit: string, without: string | null, signal?: AbortSignal): Promise<readonly PushedCommit[] | null> {
    const revisions = without === null ? [commit] : [commit, Resources.formatExcludedRevision(without)];
    const result = await this.walkAsync(Resources.pushedMessagesArguments, top, others, revisions, signal);
    const commits = result.output.toString(Resources.utf8Encoding).split(Resources.pushedMessageEnd);
    const rest = String(commits.pop());
    // A cut output may lack the missing objects that git lists last, so the commits are listed once more without their messages, and only theirs count:
    // a fetch may have moved another branch in between.
    const ending = result.isTruncated ? await this.walkAsync(Resources.pushedCommitsArguments, top, others, revisions, signal) : result;
    const listed = result.isTruncated ? ending.output.toString(Resources.utf8Encoding) : rest;
    const missing = Resources.missingObjectPattern.exec(listed);
    if (ending.exit.code === 0 && missing === null)
      return commits.map(t => new PushedCommit(t.slice(0, commit.length), t.slice(commit.length))).filter(t => !result.isTruncated || listed.includes(t.id));
    if (await this.isHeldAsync(top, commit, signal))
      throw PushedMessagesReader.failureOf(missing === null ? ending.errors.toString(Resources.utf8Encoding) : Resources.formatMissingObjects(missing[0]));
    return null;
  }

  private walkAsync(walk: readonly string[], top: string, others: readonly string[], revisions: readonly string[], signal?: AbortSignal): Promise<ProgramResult> {
    const gitArguments = new GitArguments([...walk, ...others], [...revisions, Resources.endOfRevisions]);
    return this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushedMessagesReader.LIMITS, signal));
  }

  private async isHeldAsync(top: string, commit: string, signal?: AbortSignal): Promise<boolean> {
    const run = ProgramRun.readGit(new GitArguments(Resources.heldCommitArguments), top, PushedMessagesReader.LIMITS, signal);
    const result = await this.runner.runAsync(run.withInput(Buffer.from(`${commit}\n`, Resources.utf8Encoding)));
    if (result.exit.code !== 0)
      throw PushedMessagesReader.failureOf(result.errors.toString(Resources.utf8Encoding));
    return result.output.length > 0;
  }

  private static failureOf(text: string): GitFailedException {
    return new GitFailedException(Resources.revListCommand, { text, source: UntrustedSource.Repository });
  }
}
