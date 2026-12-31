/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { constants, type Stats } from "node:fs";
import { access, lstat } from "node:fs/promises";

import { Resources } from "../resources.ts";

export class FilePresence {
  public static isGone(error: unknown): boolean {
    return error instanceof Error && "code" in error && Resources.missingFileCodes.includes(String(error.code));
  }

  public static isDenied(error: unknown): boolean {
    return error instanceof Error && "code" in error && Resources.deniedFileCodes.includes(String(error.code));
  }

  public static isUnwritable(error: unknown): boolean {
    return error instanceof Error && "code" in error && Resources.unwritableFileCodes.includes(String(error.code));
  }

  public static isDiskFull(error: unknown): boolean {
    return Resources.fullDiskCodes.includes(FilePresence.codeOf(error) ?? "");
  }

  // The code of an error the system reported, such as EIO, or null for any other error.
  public static codeOf(error: unknown): string | null {
    return FilePresence.isUnreadable(error) && error instanceof Error && "code" in error ? String(error.code) : null;
  }

  public static isUnsavable(error: unknown): boolean {
    return error instanceof Error && "code" in error && Resources.unsavableFileCodes.includes(String(error.code));
  }

  public static isUnreadable(error: unknown): boolean {
    return error instanceof Error && "syscall" in error;
  }

  public static async existsAsync(file: string, mode: number = constants.F_OK): Promise<boolean> {
    try {
      await access(file, mode);
      return true;
    } catch (error) {
      if (FilePresence.isGone(error))
        return false;
      throw error;
    }
  }

  public static async entryAsync(file: string | Buffer): Promise<Stats | null> {
    try {
      return await lstat(file);
    } catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
