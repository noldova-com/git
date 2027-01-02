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

export class UpstreamNotSetException extends GitFailureException {
  public override readonly code: FailureCode = FailureCode.Unavailable;
  public override readonly gitCode: GitCode | null = null;
  public override readonly output: IUntrustedText | null;

  // `reason` tells it when git printed nothing, as when the branch moved before its upstream was set.
  public constructor(output: IUntrustedText | null, reason: string = "") {
    super(Object.isNull(output) ? Resources.formatUpstreamNotSet(reason) : Resources.upstreamNotSet);

    this.output = output;
  }

  public override get personMessage(): string {
    return Resources.upstreamNotSetForPerson;
  }
}
