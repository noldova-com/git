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
import { GitFailureException } from "./git-failure.exception.ts";

export class SaveCutShortException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Refused;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText | null = null;

  // Without a kept file when the old text was only in memory.
  public constructor(kept: string | null, cause: unknown) {
    super(Resources.formatSaveCutShort(kept), new ExceptionOptions(cause));
  }
}
