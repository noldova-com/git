/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Failure, FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";

// One running clone or init a person may cancel, found by its connection and progress id.
export class CloneCancel {
  public readonly key: string;
  private readonly controller: AbortController = new AbortController();

  public constructor(key: string) {
    this.key = key;
  }

  public get signal(): AbortSignal {
    return this.controller.signal;
  }

  public cancel(): void {
    this.controller.abort(new MethodFailureException(new Failure(DesktopCode.Cancelled, Resources.cloneCancelled)));
  }
}
