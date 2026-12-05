/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import { GitException } from "./git.exception.ts";

export class WriteUnnamedException extends GitException {
  public readonly method: string;

  public constructor(method: string) {
    super(Resources.formatWriteUnnamed(method));

    this.method = method;
  }
}
