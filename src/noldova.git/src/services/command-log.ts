/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomUUID } from "node:crypto";

import "@noldova/context.core";
import { GitCommand, GitCommandLog, GitCommandOutput } from "@noldova/git.protocol";

import type { FailedRun } from "../models/failed-run.ts";
import { LoggedCommand } from "../models/logged-command.ts";
import { Resources } from "../resources.ts";
import { OutputCleaner } from "./output-cleaner.ts";

export class CommandLog {
  // Under null, what failed before its repository was known, such as a clone, whose folder may be gone: only its failure leads to it.
  private readonly commands: Map<string | null, LoggedCommand[]> = new Map();
  private readonly now: () => Date;
  // Another runtime's ids, which a notification may still hold, name no command of this one.
  private readonly runtime: string;
  private next: number = 1;

  public constructor(now: () => Date = () => new Date(), runtime: string = randomUUID()) {
    this.now = now;
    this.runtime = runtime;
  }

  public start(commonGitFolder: string, gitArguments: readonly string[]): (exitCode: number | null) => string {
    const started = this.now();
    return exitCode => {
      const command = this.newCommand(started, CommandLog.lineOf(gitArguments), exitCode, Math.max(0, this.now().getTime() - started.getTime()), false);
      this.add(commonGitFolder, new LoggedCommand(command));
      return command.id;
    };
  }

  // Keeps what a logged command printed, as long as the log still has the command.
  public keepOutput(id: string, output: string): void {
    for (const list of this.commands.values()) {
      const index = list.findIndex(t => t.command.id === id);
      const logged = list[index];
      if (!Object.isUndefined(logged))
        list[index] = logged.withOutput(output);
    }
  }

  // Logs a failure that no logged command stands for, and answers its id. A read that fails again in the same way, as at every refresh, keeps its one entry.
  public addFailed(commonGitFolder: string | null, line: string, run: FailedRun | null, output: string): string {
    const list = this.commands.get(commonGitFolder) ?? [];
    const isRead = run?.isRead ?? true;
    const same = isRead ? list.findIndex(t => t.command.line === line && t.output === output) : -1;
    const [earlier] = same < 0 ? [] : list.splice(same, 1);
    const command = this.newCommand(run?.startedAt ?? this.now(), line, run?.exitCode ?? null, run?.milliseconds ?? 0, true, earlier?.command.id);
    this.add(commonGitFolder, new LoggedCommand(command, output));
    return command.id;
  }

  public read(commonGitFolder: string): GitCommandLog {
    return new GitCommandLog((this.commands.get(commonGitFolder) ?? []).map(t => t.command));
  }

  public readOutput(id: string): GitCommandOutput | null {
    const logged = [...this.commands.values()].flat().find(t => t.command.id === id);
    return Object.isUndefined(logged) || Object.isNull(logged.output) ? null : new GitCommandOutput(logged.command, logged.output);
  }

  public static lineOf(gitArguments: readonly string[]): string {
    let start = 0;
    while (gitArguments[start] === Resources.configOption)
      start += 2;
    const words = gitArguments.slice(start).filter(t => t !== Resources.endOfOptions).map(t => Resources.unquotedWordPattern.test(t) ? t : `"${t.replaceAll("\"", "\\\"")}"`);
    const line = OutputCleaner.cleanLine([Resources.gitProgram, ...words].join(" ").replaceAll(Resources.controlPattern, Resources.replacementCharacter)
      .replaceAll(Resources.hiddenCharacterPattern, ""));
    return line.length > Resources.commandLineLimit ? `${line.slice(0, Resources.commandLineLimit - 1)}${Resources.ellipsis}` : line;
  }

  private newCommand(started: Date, line: string, exitCode: number | null, milliseconds: number, hasOutput: boolean, id: string = `${this.runtime}-${this.next++}`): GitCommand {
    return new GitCommand(id, started.toISOString().replace(Resources.millisecondsPattern, Resources.utcSuffix), line, exitCode, milliseconds, undefined, hasOutput);
  }

  private add(commonGitFolder: string | null, command: LoggedCommand): void {
    const list = this.commands.get(commonGitFolder) ?? [];
    list.push(command);
    list.splice(0, Math.max(0, list.length - Resources.commandLogLimit));
    this.commands.set(commonGitFolder, list);
  }
}
