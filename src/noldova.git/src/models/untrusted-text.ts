/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// What a failure is told with: the command whose output can be read, if any, and whether git failed at a read, so nothing the person asked for was tried.
import { UntrustedSource } from "@noldova/git.protocol";

import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import type { RunText } from "./run-text.ts";

export class UntrustedText implements IUntrustedText {
  public readonly text: string;
  public readonly source: UntrustedSource;
  public readonly runs: readonly RunText[];

  public constructor(text: string, source: UntrustedSource, runs: readonly RunText[] = []) {
    this.text = text;
    this.source = source;
    this.runs = runs;
  }

  // What several runs printed as one text, each run still with its own.
  public static join(texts: readonly UntrustedText[]): UntrustedText {
    return new UntrustedText(texts.map(t => t.text).join(""), UntrustedSource.Repository, texts.flatMap(t => t.runs));
  }
}
