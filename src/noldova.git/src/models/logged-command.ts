/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { GitCommand } from "@noldova/git.protocol";

// A command of the log with what it printed, kept apart so that the log itself stays light to read.
export class LoggedCommand {
  public readonly command: GitCommand;
  public readonly output: string | null;

  public constructor(command: GitCommand, output: string | null = null) {
    this.command = command;
    this.output = output;
  }

  public withOutput(output: string): LoggedCommand {
    const { id, at, line, exitCode, milliseconds } = this.command;
    return new LoggedCommand(new GitCommand(id, at, line, exitCode, milliseconds, undefined, true), output);
  }
}
