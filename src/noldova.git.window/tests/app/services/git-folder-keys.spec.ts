/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitFolderKeys } from "../../../src/app/services/git-folder-keys.ts";

class Spellings {
  public readonly one: string;
  public readonly other: string;

  public constructor(one: string, other: string) {
    this.one = one;
    this.other = other;
  }
}

describe("GitFolderKeys", () => {
  it("trims the trailing separators of a folder but keeps a root and a drive's root whole", () => {
    expect(["/work/site/", "C:\\Work\\Site\\\\", "/work/site", "/", "//", "C:\\", "C:/", "\\\\server\\share\\"].map(t => GitFolderKeys.trimmed(t)))
      .toEqual(["/work/site", "C:\\Work\\Site", "/work/site", "/", "/", "C:\\", "C:/", "\\\\server\\share"]);
  });

  it("takes two spellings of one folder as the same by separators and trailing separators, and by letter case only when it ignores case", () => {
    const pairs: readonly Spellings[] = [
      new Spellings("C:\\Work\\Site", "C:/Work/Site/"), new Spellings("/work/site", "/work/site//"), new Spellings("C:\\", "C:/"),
      new Spellings("/work/site", "/work/site-old"), new Spellings("/work/Site", "/work/site")
    ];
    const sameIn = (keys: GitFolderKeys): boolean[] => pairs.map(t => keys.isSame(t.one, t.other));

    expect([sameIn(new GitFolderKeys(false)), sameIn(new GitFolderKeys(true))])
      .toEqual([[true, true, true, false, false], [true, true, true, false, true]]);
  });

  it("ignores letter case for the window on Windows and macOS only", () => {
    expect(GitFolderKeys.ofWindow.isSame("/work/Site", "/work/site")).toBe(/Windows|Macintosh/u.test(navigator.userAgent));
  });
});
