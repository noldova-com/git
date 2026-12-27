/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";

export class GitFolderKeys {
  public static readonly ofWindow: GitFolderKeys = new GitFolderKeys(Resources.caseInsensitivePlatformPattern.test(navigator.userAgent));
  // Letter case tells folders apart on a Mac too, as its volume can: two spellings of one folder count as two there. On Windows case is still ignored.
  public static readonly exact: GitFolderKeys = GitFolderKeys.exactOn(navigator.userAgent);
  private readonly ignoresCase: boolean;
  private readonly readsBackslash: boolean;

  public constructor(ignoresCase: boolean, readsBackslash: boolean = true) {
    this.ignoresCase = ignoresCase;
    this.readsBackslash = readsBackslash;
  }

  public static exactOn(userAgent: string): GitFolderKeys {
    const isWindows: boolean = Resources.windowsPlatformPattern.test(userAgent);
    return new GitFolderKeys(isWindows, isWindows);
  }

  public static trimmed(folder: string): string {
    const trimmed: string = folder.replace(Resources.trailingSeparatorsPattern, "");
    return trimmed.length === 0 || Resources.driveOnlyPattern.test(trimmed) ? `${trimmed}${folder.charAt(trimmed.length)}` : trimmed;
  }

  public keyOf(folder: string): string {
    const key: string = this.readsBackslash ? GitFolderKeys.trimmed(folder).replaceAll("\\", "/") : folder.replace(Resources.trailingSlashesPattern, "");
    return this.ignoresCase ? key.toLowerCase() : key;
  }

  public isSame(one: string, other: string): boolean {
    return this.keyOf(one) === this.keyOf(other);
  }
}
