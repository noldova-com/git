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
    const copies = await this.copiesAsync(top, commit, previous, brought, signal);
    return copies === null ? null : brought.filter(t => !copies.has(t.id)).map(t => t.message);
  }

  // A force push, such as after a rebase, copies commits under new ids: the brought ones with the author, the time and the whole message of one the branch lost.
  private async copiesAsync(top: string, commit: string, previous: string, brought: readonly PushedCommit[], signal?: AbortSignal): Promise<ReadonlySet<string> | null> {
    const ends = [commit, previous];
    const lost = await this.authorsAsync(top, [], [previous, Resources.formatExcludedRevision(commit)], ends, signal);
    if (lost === null || lost.size === 0)
      return lost === null ? null : new Set();
    const authors = await this.authorsAsync(top, [Resources.givenCommitsArgument], brought.map(t => t.id), ends, signal);
    if (authors === null)
      return null;
    const known = new Set(authors.values());
    const messages = await this.messagesAsync(top, [...lost].filter(t => known.has(t[1])).map(t => t[0]), ends, signal);
    const contents = new Set(messages?.map(t => PushedMessagesReader.contentOf(t, lost)));
    return messages === null ? null : new Set(brought.filter(t => contents.has(PushedMessagesReader.contentOf(t, authors))).map(t => t.id));
  }

  private async authorsAsync(top: string, choice: readonly string[], revisions: readonly string[], ends: readonly string[],
    signal?: AbortSignal): Promise<ReadonlyMap<string, string> | null> {
    const result = await this.walkAsync(Resources.pushedAuthorsArguments, top, choice, revisions, signal);
    const text = result.output.toString(Resources.utf8Encoding);
    const missing = Resources.missingObjectPattern.exec(text);
    if (result.isTruncated)
      throw PushedMessagesReader.failureOf(Resources.authorsTooLong);
    if (result.exit.code !== 0 || missing !== null)
      return await this.endAsync(top, ends, result, missing, signal);
    const length = String(ends[0]).length;
    return new Map(text.split(Resources.lineFeed).slice(0, -1).map(t => [t.slice(0, length), t.slice(length)]));
  }

  // Reads on after each cut. A message that is cut on its own is longer than any that was read of the push, so no commit of the push is its copy.
  private async messagesAsync(top: string, ids: readonly string[], ends: readonly string[], signal?: AbortSignal): Promise<readonly PushedCommit[] | null> {
    const read: PushedCommit[] = [];
    let rest = ids;
    while (rest.length > 0) {
      const result = await this.walkAsync(Resources.pushedMessagesArguments, top, [Resources.givenCommitsArgument], rest, signal);
      const parts = result.output.toString(Resources.utf8Encoding).split(Resources.pushedMessageEnd);
      const missing = Resources.missingObjectPattern.exec(String(parts.pop()));
      if (!result.isTruncated && (result.exit.code !== 0 || missing !== null))
        return await this.endAsync(top, ends, result, missing, signal);
      read.push(...parts.map(t => PushedMessagesReader.commitOf(t, String(ends[0]).length)));
      rest = result.isTruncated ? rest.slice(Math.max(parts.length, 1)) : [];
    }
    return read;
  }

  private async commitsAsync(top: string, others: readonly string[], commit: string, previous: string | null, signal?: AbortSignal): Promise<readonly PushedCommit[] | null> {
    const revisions = previous === null ? [commit] : [commit, Resources.formatExcludedRevision(previous)];
    const result = await this.walkAsync(Resources.pushedMessagesArguments, top, others, revisions, signal);
    const commits = result.output.toString(Resources.utf8Encoding).split(Resources.pushedMessageEnd);
    const rest = String(commits.pop());
    // A cut output may lack the missing objects that git lists last, so the commits are listed once more without their messages, and only theirs count:
    // a fetch may have moved another branch in between.
    const ending = result.isTruncated ? await this.walkAsync(Resources.pushedCommitsArguments, top, others, revisions, signal) : result;
    const listed = result.isTruncated ? ending.output.toString(Resources.utf8Encoding) : rest;
    const missing = Resources.missingObjectPattern.exec(listed);
    if (ending.exit.code === 0 && missing === null)
      return commits.map(t => PushedMessagesReader.commitOf(t, commit.length)).filter(t => !result.isTruncated || listed.includes(t.id));
    return await this.endAsync(top, previous === null ? [commit] : [commit, previous], ending, missing, signal);
  }

  private async endAsync(top: string, ends: readonly string[], result: ProgramResult, missing: RegExpExecArray | null, signal?: AbortSignal): Promise<null> {
    for (const end of ends)
      if (!await this.isHeldAsync(top, end, signal))
        return null;
    throw PushedMessagesReader.failureOf(missing === null ? result.errors.toString(Resources.utf8Encoding) : Resources.formatMissingObjects(missing[0]));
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

  private static commitOf(text: string, idLength: number): PushedCommit {
    return new PushedCommit(text.slice(0, idLength), text.slice(idLength));
  }

  private static contentOf(commit: PushedCommit, authors: ReadonlyMap<string, string>): string {
    return `${authors.get(commit.id)}${Resources.lineFeed}${commit.message}`;
  }

  private static failureOf(text: string): GitFailedException {
    return new GitFailedException(Resources.revListCommand, { text, source: UntrustedSource.Repository });
  }
}
