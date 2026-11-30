/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { StoredNameUnmatchedException } from "../exceptions/stored-name-unmatched.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { NameMatching } from "../models/name-matching.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class StoredNamesReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private static readonly IGNORE_CASE: GitArguments = new GitArguments(Resources.ignoreCaseArguments);
  private static readonly PRECOMPOSE: GitArguments = new GitArguments(Resources.precomposeArguments);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, paths: readonly string[], present: ReadonlySet<string>, signal?: AbortSignal): Promise<readonly string[]> {
    const matching = new NameMatching(await this.isOnAsync(StoredNamesReader.IGNORE_CASE, top, signal), await this.isOnAsync(StoredNamesReader.PRECOMPOSE, top, signal));
    const folders = new Map<string, readonly string[]>();
    const stored: string[] = [];
    for (const file of paths) {
      const name = await StoredNamesReader.storedAsync(top, file, matching, folders);
      if (Object.isNull(name) && present.has(file))
        throw new StoredNameUnmatchedException(file);
      stored.push(name ?? file);
    }
    return stored;
  }

  private async isOnAsync(setting: GitArguments, top: string, signal?: AbortSignal): Promise<boolean> {
    const result = await this.runner.runAsync(ProgramRun.readGit(setting, top, StoredNamesReader.LIMITS, signal));
    if (result.exit.code === Resources.configNotFoundExitCode)
      return false;
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.configCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output.toString(Resources.utf8Encoding).replace(Resources.configValueEnd, "") === Resources.configTrue;
  }

  private static async storedAsync(top: string, file: string, matching: NameMatching, folders: Map<string, readonly string[]>): Promise<string | null> {
    const names: string[] = [];
    for (const part of file.split(Resources.posixSeparator)) {
      const entries = await StoredNamesReader.entriesAsync(path.join(top, ...names), folders);
      const name = entries.includes(part) ? part : StoredNamesReader.matchOf(entries, part, matching, file);
      if (Object.isNull(name))
        return null;
      names.push(name);
    }
    return names.join(Resources.posixSeparator);
  }

  private static matchOf(entries: readonly string[], part: string, matching: NameMatching, file: string): string | null {
    const key = matching.keyOf(part);
    const matches = entries.filter(t => matching.keyOf(t) === key);
    if (matches.length > 1)
      throw new StoredNameUnmatchedException(file);
    return matches[0] ?? null;
  }

  private static async entriesAsync(folder: string, folders: Map<string, readonly string[]>): Promise<readonly string[]> {
    const known = folders.get(folder);
    if (!Object.isUndefined(known))
      return known;
    let entries: readonly string[] = [];
    try {
      entries = await readdir(folder);
    } catch (error) {
      if (!FilePresence.isGone(error))
        throw error;
    }
    folders.set(folder, entries);
    return entries;
  }
}
