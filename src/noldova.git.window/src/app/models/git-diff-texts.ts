/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";

// Tells whether a file's two texts are still the same, without holding them.
export class GitDiffTexts {
  private readonly mark: string;

  private constructor(mark: string) {
    this.mark = mark;
  }

  public equals(other: GitDiffTexts): boolean {
    return this.mark === other.mark;
  }

  public static of(original: string, modified: string): GitDiffTexts {
    return new GitDiffTexts([original, modified].map(t => GitDiffTexts.markOf(GitDiffTexts.lines(t))).join());
  }

  public static lines(text: string): string {
    return text.replaceAll(Resources.carriageReturnLineFeed, Resources.lineFeed);
  }

  private static markOf(text: string): string {
    let first: number = 0;
    let second: number = 0;
    for (let i: number = 0; i < text.length; i++) {
      const code: number = text.charCodeAt(i);
      first = Math.imul(first ^ code, Resources.firstMarkFactor);
      second = Math.imul(second + code, Resources.secondMarkFactor) + 1;
    }

    return [text.length, first, second].join();
  }
}
