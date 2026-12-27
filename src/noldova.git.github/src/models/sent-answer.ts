/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class SentAnswer {
  public readonly status: number | null;
  public readonly reason: string | null;

  public constructor(status: number | null, reason: string | null = null) {
    this.status = status;
    this.reason = reason;
  }

  public get isAnswered(): boolean {
    return !Object.isNull(this.status) && this.status < Resources.firstServerErrorStatus;
  }

  public get isAccepted(): boolean {
    return !Object.isNull(this.status) && this.status < Resources.firstRedirectStatus;
  }
}
