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

  it("never takes two folders for one when exact: letter case and a backslash tell folders apart everywhere but on Windows", () => {
    const pairs: readonly Spellings[] = [
      new Spellings("/work/site", "/work/site//"), new Spellings("/", "//"), new Spellings("/work/Site", "/work/site"),
      new Spellings("/work/a\\b", "/work/a/b"), new Spellings("/work/a\\", "/work/a"), new Spellings("C:\\Work\\Site\\", "c:/work/site")
    ];
    const sameOn = (userAgent: string): boolean[] => pairs.map(t => GitFolderKeys.exactOn(userAgent).isSame(t.one, t.other));

    expect(["Macintosh; Intel Mac OS X 10_15_7", "X11; Linux x86_64", "Windows NT 10.0; Win64; x64"].map(t => sameOn(t)))
      .toEqual([[true, true, false, false, false, false], [true, true, false, false, false, false], [true, true, true, true, true, true]]);
  });
});
