/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitFolderKeys } from "../../../src/app/services/git-folder-keys.ts";

describe("GitFolderKeys", () => {
  const ignoresCase: boolean = /Windows|Macintosh/u.test(navigator.userAgent);

  it("trims the trailing separators of a folder but keeps a root and a drive's root whole", () => {
    expect(["/work/site/", "C:\\Work\\Site\\\\", "/work/site", "/", "//", "C:\\", "C:/", "\\\\server\\share\\"].map(t => GitFolderKeys.trimmed(t)))
      .toEqual(["/work/site", "C:\\Work\\Site", "/work/site", "/", "/", "C:\\", "C:/", "\\\\server\\share"]);
  });

  it("takes two spellings of one folder as the same, by separators and trailing separators, and by letter case only where the system ignores it", () => {
    expect([
      GitFolderKeys.isSame("C:\\Work\\Site", "C:/Work/Site/"),
      GitFolderKeys.isSame("/work/site", "/work/site//"),
      GitFolderKeys.isSame("C:\\", "C:/"),
      GitFolderKeys.isSame("/work/site", "/work/site-old"),
      GitFolderKeys.isSame("/work/Site", "/work/site")
    ]).toEqual([true, true, true, false, ignoresCase]);
  });
});
