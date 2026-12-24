/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { SecretFailureReason, SecretFailures } from "@noldova/desktop.protocol";
import type { MethodFailureException } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";

export class NotKept {
  public static hintOf(error: MethodFailureException): string {
    return SecretFailures.reasonOf(error.failure) === SecretFailureReason.Unprotected ? error.failure.message : Resources.notKeptHint;
  }
}
