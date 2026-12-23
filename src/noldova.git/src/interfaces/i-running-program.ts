/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Readable, Writable } from "node:stream";

import type { ProcessExit } from "@noldova/desktop.runtime";

// A started program's streams and its end, as Desktop's owned process has them.
export interface IRunningProgram {
  readonly input: Writable;
  readonly output: Readable;
  readonly errors: Readable;
  readonly exited: Promise<ProcessExit>;
}
