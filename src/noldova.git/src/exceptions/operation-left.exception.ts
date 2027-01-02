/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FailureCode, type GitCode, type OperationKind } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { Resources } from "../resources.ts";
import { GitFailureException } from "./git-failure.exception.ts";

// A command that failed and left, or may have left, an operation in progress that can't be told for its own, so it wasn't aborted.
export class OperationLeftException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Unavailable;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText;

  public constructor(command: string, output: IUntrustedText, left: OperationKind | null, isEmpty: boolean = false) {
    super(Resources.formatOperationLeft(command, left, isEmpty));

    this.output = output;
  }
}
