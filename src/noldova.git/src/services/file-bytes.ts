/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FileHandle } from "node:fs/promises";

import { FileNotSavableException } from "../exceptions/file-not-savable.exception.ts";

export class FileBytes {
  // Makes the bytes the open file's whole content, and returns once they are on the disk.
  public static async writeAsync(handle: FileHandle, bytes: Buffer): Promise<void> {
    let written = 0;
    while (written < bytes.length) {
      const { bytesWritten } = await handle.write(bytes, written, bytes.length - written, written);
      if (bytesWritten === 0)
        throw new FileNotSavableException();
      written += bytesWritten;
    }
    await handle.truncate(bytes.length);
    await handle.sync();
  }
}
