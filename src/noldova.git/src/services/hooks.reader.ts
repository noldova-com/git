/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import fs from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { HooksUnreadableException } from "../exceptions/hooks-unreadable.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { ConfiguredHooksReader } from "./configured-hooks.reader.ts";
import { FilePresence } from "./file-presence.ts";
import { GitVersionReader } from "./git-version.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class HooksReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.hooksPathArguments);
  private readonly runner: ProgramRunner;
  private readonly databases: AppDatabases;
  private readonly configured: ConfiguredHooksReader;

  public constructor(runner: ProgramRunner, databases: AppDatabases) {
    this.runner = runner;
    this.databases = databases;
    this.configured = new ConfiguredHooksReader(runner);
  }

  // Names the hooks this git runs: those of the hooks folder, and from the version that runs them, those of the configuration too.
  public async readAsync(top: string, names: readonly string[], signal?: AbortSignal): Promise<readonly string[] | null> {
    const [result, configured] = await Promise.all([
      this.runner.runAsync(ProgramRun.readGit(HooksReader.ARGUMENTS, top, HooksReader.LIMITS, signal)),
      this.configured.readAsync(top, signal)
    ]);
    if (result.exit.code !== 0 || Object.isNull(configured))
      return null;
    const folder = path.resolve(top, result.output.toString(Resources.utf8Encoding).replace(Resources.lineEndPattern, ""));
    const found = await Promise.all(names.map(async t => ({ name: t, isRunnable: await this.isRunnableAsync(path.join(folder, t)) })));
    if (found.some(t => Object.isNull(t.isRunnable)))
      return null;
    // The version is read anew each time, as an update of git while the app runs may start running these hooks.
    const isConfigured = names.some(t => configured.runsAt(t)) && await new GitVersionReader(this.runner).atLeastAsync(top, Resources.configuredHooksVersion);
    return found.filter(t => t.isRunnable === true || (isConfigured && configured.runsAt(t.name))).map(t => t.name);
  }

  public async readKnownAsync(top: string, names: readonly string[], signal?: AbortSignal): Promise<readonly string[]> {
    const found = await this.readAsync(top, names, signal);
    if (Object.isNull(found))
      throw new HooksUnreadableException();
    return found;
  }

  private async isRunnableAsync(file: string): Promise<boolean | null> {
    try {
      return await this.readRunnableAsync(file);
    } catch (error) {
      if (FilePresence.isGone(error))
        return false;
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
    }
  }

  private async readRunnableAsync(file: string): Promise<boolean | null> {
    const stats = await fs.stat(file);
    if (!stats.isFile())
      return false;
    if (await this.databases.includesAsync(file))
      return null;
    const handle = await fs.open(file, Resources.readFlag);
    const start = Buffer.alloc(Resources.hookStartLength);
    try {
      await handle.read(start, 0, start.length, 0);
    } finally {
      await handle.close();
    }
    return (stats.mode & Resources.executableModeBits) !== 0 || Resources.hookStarts[process.platform].includes(start.toString(Resources.latin1Encoding));
  }
}
