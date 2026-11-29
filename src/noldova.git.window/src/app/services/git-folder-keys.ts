/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";

export class GitFolderKeys {
  private static readonly ignoresCase: boolean = Resources.caseInsensitivePlatformPattern.test(navigator.userAgent);

  public static trimmed(folder: string): string {
    const trimmed: string = folder.replace(Resources.trailingSeparatorsPattern, "");
    return trimmed.length === 0 || Resources.driveOnlyPattern.test(trimmed) ? `${trimmed}${folder.charAt(trimmed.length)}` : trimmed;
  }

  public static keyOf(folder: string): string {
    const key: string = GitFolderKeys.trimmed(folder).replaceAll("\\", "/");
    return GitFolderKeys.ignoresCase ? key.toLowerCase() : key;
  }

  public static isSame(one: string, other: string): boolean {
    return GitFolderKeys.keyOf(one) === GitFolderKeys.keyOf(other);
  }
}
