/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ProcessRequest } from "@noldova/desktop.runtime";

import type { IRunningProgram } from "./i-running-program.ts";

// Starts programs for a caller that only reads what they write and how they end.
export interface IProgramStarter {
  startProcessAsync(request: ProcessRequest): Promise<IRunningProgram>;
}
