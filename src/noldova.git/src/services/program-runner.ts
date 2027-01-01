/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { addAbortListener } from "node:events";
import type { Readable } from "node:stream";
import timers from "node:timers";

import "@noldova/context.core";
import { type IRuntimePartContext, type OwnedProcess, ProgramNotFoundException } from "@noldova/desktop.runtime";
import { UntrustedSource } from "@noldova/git.protocol";

import { Access } from "../enums/access.ts";
import { Program } from "../enums/program.ts";
import { ContentMissingException } from "../exceptions/content-missing.exception.ts";
import { GhMissingException } from "../exceptions/gh-missing.exception.ts";
import { GitMissingException } from "../exceptions/git-missing.exception.ts";
import { IndexLockedException } from "../exceptions/index-locked.exception.ts";
import { ProgramTimedOutException } from "../exceptions/program-timed-out.exception.ts";
import { CapturedOutput } from "../models/captured-output.ts";
import { FailedRun } from "../models/failed-run.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRequest } from "../models/program-request.ts";
import { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Required } from "../models/required.ts";
import { Resources } from "../resources.ts";
import type { CommandLog } from "./command-log.ts";
import { FailedRuns } from "./failed-runs.ts";
import { IndexCopies } from "./index-copies.ts";
import { RunLanes } from "./run-lanes.ts";
import { WriteGuard } from "./write-guard.ts";
import { WriteQueue } from "./write-queue.ts";

export class ProgramRunner {
  private static readonly FILE_CACHE: GitArguments = new GitArguments(Resources.fileCacheArguments);
  private static readonly FILE_CACHE_LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  // One lane for each worktree's git status, whichever reader runs it, so two never read one worktree at once.
  public readonly statusLanes: RunLanes = new RunLanes();
  // The refreshed copies of worktrees' indexes, which every status and line count reads.
  public readonly indexCopies: IndexCopies = new IndexCopies();
  private readonly context: Pick<IRuntimePartContext, "startProcessAsync">;
  private readonly writes: WriteQueue = new WriteQueue();
  private readonly commands: CommandLog | null;
  private readonly settings: readonly string[];
  private readonly folderSettings: Map<string, Promise<readonly string[]>> = new Map();

  // The settings each git run takes on this platform, such as Git for Windows' file cache, unless the working folder's configuration turns that off.
  public constructor(context: Pick<IRuntimePartContext, "startProcessAsync">, commands: CommandLog | null = null, settings: readonly string[] = []) {
    this.context = context;
    this.commands = commands;
    this.settings = settings;
  }

  public async runAsync(run: ProgramRun): Promise<ProgramResult> {
    const commonGitFolder = run.commonGitFolder;
    if (Object.isNull(commonGitFolder))
      return await this.launchAsync(run, await this.settingsOfAsync(run));
    return await this.writes.runAsync(commonGitFolder, async () => {
      // The settings may take a run of git to read, so they are read before the last comparison.
      const settings = await this.settingsOfAsync(run);
      if (run.access === Access.Write)
        await WriteGuard.requireAsync(run.compare, run.isPreparing);
      const finish = run.isLogged ? this.commands?.start(commonGitFolder, run.arguments) : undefined;
      let exitCode: number | null = null;
      try {
        const result = await this.launchAsync(run, settings);
        exitCode = result.exit.code;
        return result;
      } finally {
        const id = finish?.(exitCode);
        if (!Object.isUndefined(id))
          FailedRuns.setLogged(run, id);
      }
    });
  }

  // Reads once per working folder whether the person's configuration sets core.fscache to false, on purpose, as for a network share, and then leaves it as they set it.
  private async settingsOfAsync(run: ProgramRun): Promise<readonly string[]> {
    if (run.program !== Program.Git || this.settings.length === 0)
      return [];
    let read = this.folderSettings.get(run.workingFolder);
    if (Object.isUndefined(read)) {
      read = this.readSettingsAsync(run.workingFolder);
      this.folderSettings.set(run.workingFolder, read);
    }
    return await read;
  }

  // A read that fails, as git that can't start or a value that isn't a boolean, keeps the settings for this run and is not remembered, so the next run reads again.
  private async readSettingsAsync(folder: string): Promise<readonly string[]> {
    const result = await this.launchAsync(ProgramRun.readGit(ProgramRunner.FILE_CACHE, folder, ProgramRunner.FILE_CACHE_LIMITS), []).catch(() => null);
    if (Object.isNull(result) || (result.exit.code !== 0 && result.exit.code !== Resources.configNotFoundExitCode)) {
      this.folderSettings.delete(folder);
      return this.settings;
    }
    return result.exit.code === 0 && result.output.toString(Resources.utf8Encoding).trim() === Resources.configFalse ? [] : this.settings;
  }

  private async launchAsync(run: ProgramRun, settings: readonly string[]): Promise<ProgramResult> {
    const limit = new AbortController();
    const timer: NodeJS.Timeout = timers.setTimeout(() => limit.abort(), run.limits.milliseconds);
    const signal = Object.isUndefined(run.signal) ? limit.signal : AbortSignal.any([run.signal, limit.signal]);
    const request = new ProgramRequest(run, signal, settings);
    const started = new Date();
    try {
      const process = await this.startProcessAsync(run, request, limit.signal);
      const result = await this.collectAsync(process, run.input, request.program, run.limits.outputBytes, signal, run.onErrors, run.onOutput).finally(() => this.throwIfStopped(run, request, limit.signal));
      if (result.exit.code !== 0)
        FailedRuns.add(new FailedRun(run, result, started, Math.max(0, Date.now() - started.getTime())));
      if (ProgramRunner.isIndexLocked(run, result))
        throw new IndexLockedException();
      if (ProgramRunner.isContentMissing(run, result))
        throw new ContentMissingException({ text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
      return result;
    } finally {
      timers.clearTimeout(timer);
    }
  }

  private async startProcessAsync(run: ProgramRun, request: ProgramRequest, limit: AbortSignal): Promise<OwnedProcess> {
    try {
      return await this.context.startProcessAsync(request);
    } catch (error) {
      this.throwIfStopped(run, request, limit);
      if (!(error instanceof ProgramNotFoundException))
        throw error;
      throw run.program === Program.Git ? new GitMissingException(request.program, error) : new GhMissingException(request.program, error);
    }
  }

  private async collectAsync(
    process: OwnedProcess,
    input: Buffer,
    program: string,
    outputBytes: number,
    stop: AbortSignal,
    onErrors: ((chunk: Buffer) => void) | null,
    onOutput: ((chunk: Buffer) => void) | null): Promise<ProgramResult> {
    let stopping: Promise<unknown> = Promise.resolve();
    // A run with no input closes standard input without a write: a git that ended first would break the pipe, which Desktop logs.
    process.input.on("error", () => undefined);
    if (input.length === 0)
      process.input.end();
    else
      process.input.end(input);
    const listening = addAbortListener(stop, () => void process.exited.then(() => {
      process.output.destroy();
      process.errors.destroy();
    }));
    try {
      const [output, errors, exit] = await Promise.all([
        this.readAsync(process.output, program, outputBytes, Object.isNull(onOutput) ? () => stopping = process.stopAsync() : undefined, onOutput),
        this.readAsync(process.errors, program, Resources.errorsOutputBytes, undefined, onErrors),
        process.exited
      ]);
      return new ProgramResult(exit, output.bytes, errors.lines, output.isTruncated);
    } finally {
      listening[Symbol.dispose]();
      await stopping;
    }
  }

  private async readAsync(stream: Readable, program: string, limit: number, onLimit?: () => void, onChunk: ((chunk: Buffer) => void) | null = null): Promise<CapturedOutput> {
    const chunks: Buffer[] = [];
    let size = 0;
    let isTruncated = false;
    for await (const chunk of stream) {
      const bytes = Required.bytes(chunk, program, Resources.outputPart);
      onChunk?.(bytes);
      if (isTruncated)
        continue;
      const room = limit - size;
      if (bytes.length > room) {
        chunks.push(bytes.subarray(0, room));
        size = limit;
        isTruncated = true;
        onLimit?.();
      } else {
        chunks.push(bytes);
        size += bytes.length;
      }
    }
    return new CapturedOutput(Buffer.concat(chunks), isTruncated);
  }

  private throwIfStopped(run: ProgramRun, request: ProgramRequest, limit: AbortSignal): void {
    if (run.signal?.aborted === true)
      throw run.signal.reason;
    if (limit.aborted)
      throw new ProgramTimedOutException(request.program, run.limits.milliseconds);
  }

  private static isContentMissing(run: ProgramRun, result: ProgramResult): boolean {
    return run.access === Access.Read && Object.isNull(run.gitFolder) && result.exit.code === Resources.gitFatalExitCode
      && Resources.contentMissingPattern.test(result.errors.toString(Resources.utf8Encoding));
  }

  private static isIndexLocked(run: ProgramRun, result: ProgramResult): boolean {
    return !Object.isNull(run.gitFolder) && result.exit.code === Resources.gitFatalExitCode && Resources.indexLockedPattern.test(result.errors.toString(Resources.utf8Encoding));
  }
}
