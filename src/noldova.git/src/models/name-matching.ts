/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { StoredNameUnmatchedException } from "../exceptions/stored-name-unmatched.exception.ts";
import { Resources } from "../resources.ts";

export class NameMatching {
  public readonly ignoreCase: boolean;
  public readonly precompose: boolean;

  public constructor(ignoreCase: boolean, precompose: boolean) {
    this.ignoreCase = ignoreCase;
    this.precompose = precompose;
  }

  public storedOf(entries: readonly string[], part: string, file: string): string | null {
    if (entries.includes(part))
      return part;
    const key = this.keyOf(part);
    const matches = entries.filter(t => this.keyOf(t) === key);
    if (matches.length > 1)
      throw new StoredNameUnmatchedException(file);
    return matches[0] ?? null;
  }

  public keyOf(name: string): string {
    const composed = this.precompose ? name.normalize(Resources.composedForm) : name;
    return this.ignoreCase ? composed.toLowerCase() : composed;
  }
}
