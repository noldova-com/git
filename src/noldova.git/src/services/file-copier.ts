/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { type IRuntimePartContext, ProcessRequest } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// Copies a file with the system's own program, since Node's copy leaves out a file's extended attributes and access control list.
export class FileCopier {
  private readonly context: Pick<IRuntimePartContext, "startProcessAsync">;
  private readonly platform: NodeJS.Platform;

  public constructor(context: Pick<IRuntimePartContext, "startProcessAsync">, platform: NodeJS.Platform) {
    this.context = context;
    this.platform = platform;
  }

  // Makes the copy in a folder only the person can open. False when the system has no such program, or it fails, as where it doesn't know the option.
  public async copyAsync(file: string, copy: string): Promise<boolean> {
    const options = Resources.copyOptions[this.platform];
    if (Object.isUndefined(options))
      return false;
    await mkdir(path.dirname(copy), { recursive: true, mode: Resources.privateFolderMode });
    return await this.runAsync(Resources.copyProgram, [...options, file, copy]);
  }

  // Removes a copy's folder. A copied access control list can deny deleting the copy, so it's cleared first when the system refuses.
  public async removeAsync(folder: string): Promise<void> {
    try {
      await rm(folder, { recursive: true, force: true });
    } catch (error) {
      if (!FilePresence.isDenied(error))
        throw error;
      await this.runAsync(Resources.modeProgram, [...Resources.noAccessListOptions, folder]);
      await rm(folder, { recursive: true, force: true });
    }
  }

  private async runAsync(program: string, programArguments: readonly string[]): Promise<boolean> {
    try {
      const folder = path.dirname(programArguments.slice(-1).join(""));
      const process = await this.context.startProcessAsync(
        new ProcessRequest(program, programArguments, folder, Resources.programEnvironment, [], AbortSignal.timeout(Resources.copyMilliseconds)));
      process.input.destroy();
      process.output.resume();
      process.errors.resume();
      return (await process.exited).code === 0;
    } catch {
      return false;
    }
  }
}
