/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { ProcessRequest } from "@noldova/desktop.runtime";

import { Access } from "../enums/access.ts";
import { Program } from "../enums/program.ts";
import { Resources } from "../resources.ts";
import type { ProgramRun } from "./program-run.ts";

export class ProgramRequest extends ProcessRequest {

  public constructor(run: ProgramRun, signal: AbortSignal, settings: readonly string[] = []) {
    const isGit = run.program === Program.Git;
    super(
      isGit ? Resources.gitProgram : Resources.ghProgram,
      isGit ? [...(run.access === Access.Read ? Resources.gitReadOptions : Resources.gitWriteOptions), ...(Object.isNull(run.indexFile) ? [] : Resources.indexFileOptions), ...settings, ...run.arguments] : run.arguments,
      run.workingFolder,
      ProgramRequest.environmentOf(run),
      Resources.inheritedEnvironment,
      signal);
  }

  private static environmentOf(run: ProgramRun): Readonly<Record<string, string>> {
    const environment = run.access === Access.Read ? Resources.readEnvironment : Resources.programEnvironment;
    return Object.isNull(run.indexFile) ? environment : { ...environment, [Resources.indexFileVariable]: run.indexFile };
  }
}
