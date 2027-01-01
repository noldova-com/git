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
  private static readonly ENVIRONMENTS: Readonly<Record<Access, Readonly<Record<string, string>>>> = {
    [Access.Read]: Resources.readEnvironment,
    [Access.Load]: Resources.loadEnvironment,
    [Access.Write]: Resources.programEnvironment
  };

  public constructor(run: ProgramRun, signal: AbortSignal, settings: readonly string[] = []) {
    const isGit = run.program === Program.Git;
    super(
      isGit ? Resources.gitProgram : Resources.ghProgram,
      isGit ? [...(run.access === Access.Write ? Resources.gitWriteOptions : Resources.gitReadOptions), ...(Object.isNull(run.indexFile) ? [] : Resources.indexFileOptions), ...settings, ...run.arguments] : run.arguments,
      run.workingFolder,
      ProgramRequest.environmentOf(run),
      Resources.inheritedEnvironment,
      signal);
  }

  private static environmentOf(run: ProgramRun): Readonly<Record<string, string>> {
    const environment = { ...ProgramRequest.ENVIRONMENTS[run.access], ...run.variables };
    return Object.isNull(run.indexFile) ? environment : { ...environment, [Resources.indexFileVariable]: run.indexFile };
  }
}
