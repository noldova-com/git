/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RunNotice {
  public readonly text: string;
  public readonly isFailure: boolean;

  public constructor(text: string, isFailure: boolean) {
    this.text = text;
    this.isFailure = isFailure;
  }
}
