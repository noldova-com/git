/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ExceptionOptions } from "@noldova/context.exceptions";
import { FailureCode, type GitCode } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { Resources } from "../resources.ts";
import { FilePresence } from "../services/file-presence.ts";
import { GitFailureException } from "./git-failure.exception.ts";

export class SaveFailedException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Refused;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText | null = null;

  // The code is the system's own for what went wrong, or null when it gave none.
  public constructor(cause: unknown, code: string | null = FilePresence.codeOf(cause)) {
    super(Resources.formatSaveFailed(code), new ExceptionOptions(cause));
  }
}
