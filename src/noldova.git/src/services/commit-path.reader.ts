/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { GitCommitPath, GitCommitPaths, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { UnreadableOutputException } from "../exceptions/unreadable-output.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class CommitPathReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.graphOutputBytes, Resources.gitReadMilliseconds);
  private static readonly HEAD: GitArguments = new GitArguments([...Resources.readCommitArguments, Resources.headRevision]);
  private static readonly PATHS: GitArguments = new GitArguments(Resources.commitPathArguments);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, limit: number, skip: number, signal?: AbortSignal): Promise<GitCommitPaths> {
    const listed = await this.runner.runAsync(ProgramRun.readGit(new GitArguments([...Resources.messageCommitArguments, Resources.formatMaxCount(limit),
      Resources.formatSkip(skip)]), top, CommitPathReader.LIMITS, signal));
    if (listed.exit.code !== 0) {
      const head = await this.runner.runAsync(ProgramRun.readGit(CommitPathReader.HEAD, top, CommitPathReader.LIMITS, signal));
      if (head.exit.code === Resources.revisionMissingExitCode)
        return new GitCommitPaths([]);
      throw CommitPathReader.failed(listed.errors);
    }
    if (listed.isTruncated)
      throw CommitPathReader.unreadable();
    const ids = listed.output.toString(Resources.utf8Encoding).split(Resources.lineEnd).filter(t => t.length > 0);
    if (!ids.every(t => Resources.objectIdPattern.test(t)))
      throw CommitPathReader.unreadable();
    if (ids.length === 0)
      return new GitCommitPaths([]);
    const run = ProgramRun.readGit(CommitPathReader.PATHS, top, CommitPathReader.LIMITS, signal)
      .withInput(Buffer.from(ids.map(t => t + Resources.lineEnd).join(""), Resources.utf8Encoding));
    const read = await this.runner.runAsync(run);
    if (read.exit.code !== 0)
      throw CommitPathReader.failed(read.errors);
    if (read.isTruncated)
      throw CommitPathReader.unreadable();
    return new GitCommitPaths(CommitPathReader.parse(read.output.toString(Resources.utf8Encoding), ids));
  }

  private static parse(output: string, ids: readonly string[]): GitCommitPath[] {
    const fields = output.split(Resources.nulCharacter);
    if (fields.pop() !== "")
      throw CommitPathReader.unreadable();
    const commits: GitCommitPath[] = [];
    let index = 0;
    for (const [at, id] of ids.entries()) {
      if (fields[index] !== id)
        throw CommitPathReader.unreadable();
      index++;
      const paths: string[] = [];
      const first = fields[index];
      if (!Object.isUndefined(first) && first.startsWith(Resources.lineEnd)) {
        paths.push(first.slice(Resources.lineEnd.length));
        index++;
        const next = ids[at + 1];
        for (let field = fields[index]; !Object.isUndefined(field) && field !== next; field = fields[++index])
          paths.push(field);
      }
      commits.push(new GitCommitPath(id, paths.filter(t => CommitPathReader.isAccepted(id, t)).slice(0, Resources.commitPathsLimit)));
    }
    if (index !== fields.length)
      throw CommitPathReader.unreadable();
    return commits;
  }

  private static isAccepted(id: string, path: string): boolean {
    try {
      return new GitCommitPath(id, [path]).paths.length === 1;
    }
    catch {
      return false;
    }
  }

  private static failed(errors: Buffer): GitFailedException {
    return new GitFailedException(Resources.logCommand, { text: errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
  }

  private static unreadable(): UnreadableOutputException {
    return new UnreadableOutputException(Resources.logCommand, Resources.commitsPart);
  }
}
