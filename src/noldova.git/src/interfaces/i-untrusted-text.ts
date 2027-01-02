/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// What a failure is told with: the command whose output can be read, if any, and whether git failed at a read, so nothing the person asked for was tried.
import type { UntrustedSource } from "@noldova/git.protocol";

import type { RunText } from "../models/run-text.ts";

export interface IUntrustedText {
  readonly text: string;
  readonly source: UntrustedSource;
  // The runs the text comes from, or none when no command of git printed it.
  readonly runs?: readonly RunText[];
}
