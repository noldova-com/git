/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import childProcess from "node:child_process";
import { vi } from "vitest";

import { ExecCall } from "./exec-call.ts";

export class ExecPassThroughFixture {
  public static readonly COMMAND_LIMIT: number = 600_000;

  private static readonly EXEC_FILE_SYNC: typeof childProcess.execFileSync = childProcess.execFileSync;

  private readonly recorded: ExecCall[] = [];

  public constructor() {
    vi.spyOn(childProcess, "execFileSync").mockImplementation((command: string, arguments_?: readonly string[], options?: childProcess.ExecFileSyncOptions) =>
      this.passThroughAtTheCommandLimit(command, arguments_, options));
  }

  public get calls(): readonly ExecCall[] {
    return this.recorded;
  }

  private passThroughAtTheCommandLimit(command: string, arguments_: readonly string[] | undefined, options: childProcess.ExecFileSyncOptions | undefined): ReturnType<typeof childProcess.execFileSync> {
    this.recorded.push(new ExecCall(command, arguments_, options?.timeout));

    return ExecPassThroughFixture.EXEC_FILE_SYNC(command, arguments_, { ...options, timeout: ExecPassThroughFixture.COMMAND_LIMIT });
  }
}
