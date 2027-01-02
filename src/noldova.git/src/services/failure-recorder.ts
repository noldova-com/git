/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";

import { GitFailureException } from "../exceptions/git-failure.exception.ts";
import type { CommandRun } from "../models/command-run.ts";
import { FailureRecord } from "../models/failure-record.ts";
import type { RunText } from "../models/run-text.ts";
import { Resources } from "../resources.ts";
import { CommandLog } from "./command-log.ts";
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
    try {
      return await work();
    } catch (error) {
      if (error instanceof GitFailureException && !this.records.has(error))
        this.records.set(error, this.record(error, commonGitFolder));
      throw error;
    }
  }

  // Each run the failure comes from keeps what it printed itself. The failure leads to the first, and to none when no command of git explains it.
  private record(error: GitFailureException, commonGitFolder: string | null): FailureRecord {
    const runs = error.output?.runs ?? [];
    const ids = runs.map(t => this.keep(t, commonGitFolder));
    return new FailureRecord(ids.find(t => !Object.isNull(t)) ?? null, runs[0]?.run.isRead ?? false);
  }

  private keep({ run, text }: RunText, commonGitFolder: string | null): string | null {
    const output = OutputCleaner.cut(OutputCleaner.clean(text), Resources.commandOutputCharacters);
    if (output.trim().length === 0)
      return null;
    if (Object.isNull(run.id))
      return this.commands.addFailed(commonGitFolder, FailureRecorder.lineOf(run), run, output);
    this.commands.keepOutput(run.id, output);
    return run.id;
  }

  // A read's arguments can hold what the person searched or a configuration's value, so only its command is named.
  private static lineOf({ run, isRead }: CommandRun): string {
    return CommandLog.lineOf(isRead ? run.arguments.filter(t => Resources.commandNamePattern.test(t)).slice(0, 1) : run.arguments);
  }
}
