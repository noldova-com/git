/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";

import { Access } from "../enums/access.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitFailureException } from "../exceptions/git-failure.exception.ts";
import type { FailedRun } from "../models/failed-run.ts";
import { FailureRecord } from "../models/failure-record.ts";
import { Resources } from "../resources.ts";
import { CommandLog } from "./command-log.ts";
import { FailedRuns } from "./failed-runs.ts";
import { MethodFailures } from "./method-failures.ts";
import { OutputCleaner } from "./output-cleaner.ts";
import { PersonSentences } from "./person-sentences.ts";

// Tells the window each failure in the person's words, and keeps git's own, cleaned, with the command that failed in the command log. Nothing of it reaches an agent.
export class FailureRecorder {
  private readonly commands: CommandLog;
  // By the failure itself, which every request that shared one read gets.
  private readonly records: WeakMap<GitFailureException, FailureRecord> = new WeakMap();

  public constructor(commands: CommandLog) {
    this.commands = commands;
  }

  public async answerAsync<T>(method: string, work: () => Promise<T>): Promise<T> {
    try {
      return await this.recordAsync(null, work);
    } catch (error) {
      const record = error instanceof GitFailureException ? this.records.get(error) : undefined;
      throw MethodFailures.toMethodFailure(error, PersonSentences.of(method, error, record?.isRead ?? false), record?.commandId ?? null);
    }
  }

  // `commonGitFolder` is the repository whose log a failed read goes to, and null before one is found.
  public async recordAsync<T>(commonGitFolder: string | null, work: () => Promise<T>): Promise<T> {
    return await FailedRuns.runAsync(async runs => {
      try {
        return await work();
      } catch (error) {
        if (error instanceof GitFailureException && !this.records.has(error))
          this.records.set(error, this.record(error, commonGitFolder, runs));
        throw error;
      }
    });
  }

  private record(error: GitFailureException, commonGitFolder: string | null, runs: FailedRuns): FailureRecord {
    if (Object.isNull(error.output))
      return new FailureRecord(null, false);
    const run = runs.find(error.output.text);
    const isRead = run?.isRead ?? false;
    const output = OutputCleaner.cut(OutputCleaner.clean(error.output.text), Resources.commandOutputCharacters);
    if (output.trim().length === 0)
      return new FailureRecord(null, isRead);
    const id = Object.isNull(run) ? null : runs.idOf(run);
    if (Object.isNull(id))
      return new FailureRecord(this.commands.addFailed(commonGitFolder, FailureRecorder.lineOf(error, run), run, output), isRead);
    this.commands.keepOutput(id, output);
    return new FailureRecord(id, isRead);
  }

  // A read's arguments can hold what the person searched or a configuration's value, so only its command is named.
  private static lineOf(error: GitFailureException, run: FailedRun | null): string {
    if (!Object.isNull(run) && run.run.access === Access.Write)
      return CommandLog.lineOf(run.run.arguments);
    const command = Object.isNull(run) ? error instanceof GitFailedException ? error.command : "" : run.run.arguments.find(t => Resources.commandNamePattern.test(t)) ?? "";
    return CommandLog.lineOf([command.split(" ", 1)[0] ?? ""].filter(t => t.length > 0));
  }
}
