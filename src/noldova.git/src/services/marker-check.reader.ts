/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitMarkerCheck } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import type { ProgramResult } from "../models/program-result.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { UntrustedText } from "../models/untrusted-text.ts";
import { Resources } from "../resources.ts";
import { FilterOptionsReader } from "./filter-options.reader.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class MarkerCheckReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.diffOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.markerCheckArguments, [Resources.headLabel], Resources.markerCheckPaths);
  private static readonly ESCAPED_BYTES: ReadonlyMap<string, number> = new Map([...Resources.cEscapes].map(([byte, letter]) => [letter, byte]));
  private readonly runner: ProgramRunner;
  private readonly filters: FilterOptionsReader;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
    this.filters = new FilterOptionsReader(runner);
  }

  // The lines that name the leftover markers, with the check that found them, or null when there are none.
  public async readLeftAsync(top: string, signal?: AbortSignal): Promise<UntrustedText | null> {
    const result = await this.checkAsync(top, signal);
    const lines = MarkerCheckReader.linesOf(result);
    return lines.length === 0 ? null : result.toText(lines.join(Resources.lineEnd));
  }

  public async readAsync(top: string, signal?: AbortSignal): Promise<GitMarkerCheck> {
    const lines = MarkerCheckReader.linesOf(await this.checkAsync(top, signal));
    return new GitMarkerCheck([...new Set(lines.map(t => MarkerCheckReader.unquote(t.replace(Resources.leftoverMarkerEndPattern, ""))))]);
  }

  private async checkAsync(top: string, signal?: AbortSignal): Promise<ProgramResult> {
    const gitArguments = MarkerCheckReader.ARGUMENTS.withSettings(await this.filters.readAsync(top, signal));
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, MarkerCheckReader.LIMITS, signal));
    if (Object.isNull(result.exit.code) || result.exit.code >= Resources.gitFatalExitCode || result.isTruncated)
      throw new GitFailedException(Resources.diffCommand, result.errorText);
    return result;
  }

  private static linesOf(result: ProgramResult): readonly string[] {
    return result.output.toString(Resources.utf8Encoding).match(Resources.leftoverMarkerPattern) ?? [];
  }

  private static unquote(name: string): string {
    if (!name.startsWith(Resources.quoteMark))
      return name;
    const text = name.slice(1, -1);
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i++) {
      if (text.charAt(i) !== Resources.backslash) {
        bytes.push(text.charCodeAt(i));
        continue;
      }
      const octal = text.slice(i + 1, i + 4);
      if (Resources.octalEscapePattern.test(octal)) {
        bytes.push(Number.parseInt(octal, 8));
        i += 3;
        continue;
      }
      i++;
      bytes.push(MarkerCheckReader.ESCAPED_BYTES.get(text.charAt(i)) ?? text.charCodeAt(i));
    }
    return Buffer.from(bytes).toString(Resources.utf8Encoding);
  }
}
