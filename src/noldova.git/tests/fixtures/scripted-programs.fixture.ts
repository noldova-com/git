/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ProcessRequest } from "@noldova/desktop.runtime";

import type { IProgramStarter } from "../../src/interfaces/i-program-starter.ts";
import type { ScriptedProcess } from "./scripted-process.fixture.ts";

// Answers for each system program without starting one, and keeps what was asked.
export class ScriptedPrograms implements IProgramStarter {
  public readonly asked: (readonly string[])[] = [];
  private readonly answer: (program: string, files: readonly string[]) => ScriptedProcess | Promise<ScriptedProcess>;

  // The answer gets the program and the paths after its --.
  public constructor(answer: (program: string, files: readonly string[]) => ScriptedProcess | Promise<ScriptedProcess>) {
    this.answer = answer;
  }

  public async startProcessAsync(request: ProcessRequest): Promise<ScriptedProcess> {
    this.asked.push([request.program, ...request.arguments]);
    return await this.answer(request.program, request.arguments.slice(request.arguments.indexOf("--") + 1));
  }
}
