/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostingNames } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class GitHubRateLimitedException extends MethodFailureException {
  public readonly until: number;
  public readonly isShared: boolean;

  public constructor(until: number | null, isShared: boolean) {
    const time: number = until ?? Date.now() + Resources.rateLimitedWait;
    super(new Failure(FailureCode.Unavailable, Resources.formatRateLimited(new Date(time).toISOString()), { [HostingNames.rateLimitedUntilDetail]: time }));
    this.until = time;
    this.isShared = isShared;
  }
}
