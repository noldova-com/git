/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ExceptionOptions } from "@noldova/context.exceptions";
import type { MethodFailureException } from "@noldova/desktop.runtime";

import { NotKept } from "../models/not-kept.ts";
import { Resources } from "../resources.ts";
import { GitHubException } from "./github.exception.ts";

export class SignInNotKeptException extends GitHubException {
  public readonly hint: string;

  public constructor(cause: MethodFailureException) {
    super(Resources.signInNotKeptMessage, new ExceptionOptions(cause));
    this.hint = NotKept.hintOf(cause);
  }
}
