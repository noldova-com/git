/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class NameMatching {
  public readonly ignoreCase: boolean;
  public readonly precompose: boolean;

  public constructor(ignoreCase: boolean, precompose: boolean) {
    this.ignoreCase = ignoreCase;
    this.precompose = precompose;
  }

  public keyOf(name: string): string {
    const composed = this.precompose ? name.normalize(Resources.composedForm) : name;
    return this.ignoreCase ? composed.toLowerCase() : composed;
  }
}
