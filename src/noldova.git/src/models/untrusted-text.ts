/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { UntrustedSource } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";

export class UntrustedText implements IUntrustedText {
  public readonly text: string;
  public readonly source: UntrustedSource;

  public constructor(text: string, source: UntrustedSource) {
    this.text = text;
    this.source = source;
  }
}
