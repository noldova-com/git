/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { FailureCode, type GitCode } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { Resources } from "../resources.ts";
import { GitFailureException } from "./git-failure.exception.ts";

// A load of what a partial clone left out that git failed for a reason the module doesn't know.
export class ContentNotLoadedException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Git;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText | null;

  public constructor(output: IUntrustedText) {
    super(Resources.contentNotLoaded);

    this.output = output;
  }
}
