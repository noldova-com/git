/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";

import { Resources } from "../resources.ts";

// A short mark of a file's content: the start of its hash, long enough that two contents of one file never share it by accident.
export class ContentMark {
  public static ofBytes(content: Buffer): string {
    return createHash(Resources.digestAlgorithm).update(content).digest(Resources.hexEncoding).slice(0, Resources.contentMarkLength);
  }

  // Null for anything but a regular file, such as a link or a folder.
  public static async ofFileAsync(file: string): Promise<string | null> {
    if (!(await lstat(file)).isFile())
      return null;
    const hash = createHash(Resources.digestAlgorithm);
    const parts: AsyncIterable<Buffer> = createReadStream(file);
    for await (const part of parts)
      hash.update(part);
    return hash.digest(Resources.hexEncoding).slice(0, Resources.contentMarkLength);
  }
}
