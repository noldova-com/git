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
  private readonly ignoresCase: boolean;

  public constructor(ignoresCase: boolean) {
    this.ignoresCase = ignoresCase;
  }

  public static trimmed(folder: string): string {
    const trimmed: string = folder.replace(Resources.trailingSeparatorsPattern, "");
    return trimmed.length === 0 || Resources.driveOnlyPattern.test(trimmed) ? `${trimmed}${folder.charAt(trimmed.length)}` : trimmed;
  }

  public keyOf(folder: string): string {
    const key: string = GitFolderKeys.trimmed(folder).replaceAll("\\", "/");
    return this.ignoresCase ? key.toLowerCase() : key;
  }

  public isSame(one: string, other: string): boolean {
    return this.keyOf(one) === this.keyOf(other);
  }
}
