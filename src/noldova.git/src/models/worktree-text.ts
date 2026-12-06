/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class WorktreeText {
  public readonly text: string | null;
  public readonly missing: boolean;

  public constructor(text: string | null, missing: boolean) {
    this.text = text;
    this.missing = missing;
  }
}
