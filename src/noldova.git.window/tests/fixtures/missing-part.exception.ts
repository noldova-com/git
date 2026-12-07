/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Exception } from "@noldova/context.exceptions";

export class MissingPartException extends Exception {
  public override readonly name: string = "MissingPartException";
  public readonly part: string;

  public constructor(part: string) {
    super(`The test found no ${part}.`);
    this.part = part;
  }
}
