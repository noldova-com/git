/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";

import "@noldova/context.core";
import { ProcessRequest } from "@noldova/desktop.runtime";

import { SaveFailedException } from "../exceptions/save-failed.exception.ts";
import type { IProgramStarter } from "../interfaces/i-program-starter.ts";
import type { IRunningProgram } from "../interfaces/i-running-program.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// Copies a file with the system's own program, since Node's copy leaves out a file's extended attributes and access control list.
export class FileCopier {
  private readonly context: IProgramStarter;
  private readonly platform: NodeJS.Platform;

  public constructor(context: IProgramStarter, platform: NodeJS.Platform) {
    this.context = context;
    this.platform = platform;
  }

  // Makes the copy in a folder only the person can open. False when the system has no such program, and when the copy's access control list may not be the
  // file's, or that fails, as on a disk that can't store the list. A full disk refuses the save, since it would cut a write in place short too.
  // On macOS, cp leaves out the entries the file inherited. On Linux, the copy of a file without a list keeps the entries its folder passes on.
  public async copyAsync(file: string, copy: string): Promise<boolean> {
    const options = Resources.copyOptions[this.platform];
    if (Object.isUndefined(options))
      return false;
    if (!await this.makePrivateFolderAsync(path.dirname(copy)))
      return false;
    const copying = await this.startAsync(Resources.copyProgram, [...options, file, copy]);
    if (Object.isNull(copying) || !await FileCopier.isCopiedAsync(copying))
      return false;
    return await this.hasSameAccessListAsync(file, copy);
  }

  // Makes a folder only the person can open. On macOS it inherits access control entries whatever its mode, so they are cleared. False when they can't be.
  // On Linux the mode masks the entries it inherits.
  public async makePrivateFolderAsync(folder: string): Promise<boolean> {
    await mkdir(folder, { recursive: true, mode: Resources.privateFolderMode });
    if (this.platform !== "darwin")
      return true;
    await this.runAsync(Resources.modeProgram, [...Resources.noAccessListOptions, folder]);
    const listed = await this.runAsync(Resources.listProgram, [...Resources.accessListOptions, folder]);
    return !Object.isNull(listed) && !Resources.accessEntryPattern.test(listed);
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

  // On Linux, ls says only that a file has a list, so both files must have none.
  private async hasSameAccessListAsync(file: string, copy: string): Promise<boolean> {
    const isLinux = this.platform === "linux";
    const listed = await this.runAsync(Resources.listProgram, [...isLinux ? Resources.accessMarkOptions : Resources.accessListOptions, file, copy]);
    if (Object.isNull(listed))
      return false;
    if (isLinux)
      return listed.trimEnd().split("\n").every(t => Resources.noAccessEntriesPattern.test(t));
    return new Set(listed.split(Resources.listedFilePattern).map(t => t.slice(t.indexOf("\n")))).size === 1;
  }

  // What the program wrote, or null when it failed or couldn't be started.
  private async runAsync(program: string, programArguments: readonly string[]): Promise<string | null> {
    const process = await this.startAsync(program, programArguments);
    return Object.isNull(process) ? null : await FileCopier.outputAsync(process);
  }

  // Null when the program couldn't be started.
  private async startAsync(program: string, programArguments: readonly string[]): Promise<IRunningProgram | null> {
    const folder = path.dirname(programArguments.slice(-1).join(""));
    const request = new ProcessRequest(program, programArguments, folder, Resources.programEnvironment, [], AbortSignal.timeout(Resources.copyMilliseconds));
    try {
      return await this.context.startProcessAsync(request);
    } catch {
      return null;
    }
  }

  // False when the copy failed for another reason than a full disk.
  private static async isCopiedAsync(copying: IRunningProgram): Promise<boolean> {
    const errors = text(copying.errors);
    copying.input.destroy();
    copying.output.resume();
    try {
      const [failure, exit] = await Promise.all([errors, copying.exited]);
      if (exit.code === 0)
        return true;
      if (!Resources.fullDiskPattern.test(failure))
        return false;
    } catch {
      return false;
    }
    throw new SaveFailedException(null, Resources.fullDiskCode);
  }

  // What a program wrote, or null when it failed.
  private static async outputAsync(process: IRunningProgram): Promise<string | null> {
    try {
      process.input.destroy();
      process.errors.resume();
      const [output, exit] = await Promise.all([text(process.output), process.exited]);
      return exit.code === 0 ? output : null;
    } catch {
      return null;
    }
  }
}
