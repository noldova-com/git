/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readFile } from "node:fs/promises";

import { FilePresence } from "../../src/services/file-presence.ts";

export class OptionalFile {
  // Null only for a file that isn't there. One that can't be read throws, so it never counts as absent.
  public static async readAsync(file: string, encoding: BufferEncoding): Promise<string | null> {
    try {
      return await readFile(file, encoding);
    }
    catch (error) {
      if (FilePresence.isGone(error))
        return null;
      throw error;
    }
  }
}
