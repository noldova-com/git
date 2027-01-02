/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FailureCode, type GitCode, GitFailure } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { Resources } from "../resources.ts";
import { GitFailureException } from "./git-failure.exception.ts";

export class GitFailedException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Unavailable;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText;
  public readonly command: string;

  public constructor(command: string, output: IUntrustedText) {
    super(Resources.formatGitFailed(command));

    this.output = output;
    this.command = command;
  }

  public override get personMessage(): string {
    return GitFailure.readFailedMessage;
  }
}
