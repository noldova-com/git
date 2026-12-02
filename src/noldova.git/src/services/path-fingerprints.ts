/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readlink } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

// What each path holds, as a short text that differs when its content, its kind or a link's target changes, or null
// when nothing is there, so a later read tells whether a path changed since.
export class PathFingerprints {
  public static async readAsync(top: string, paths: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
    const read = new Map<string, string | null>();
    for (const relative of paths)
      read.set(relative, await PathFingerprints.ofAsync(path.join(top, relative)));
    return read;
  }

  public static async changedAsync(top: string, before: ReadonlyMap<string, string | null>): Promise<readonly string[]> {
    const now = await PathFingerprints.readAsync(top, [...before.keys()]);
    return [...before].filter(([relative, fingerprint]) => now.get(relative) !== fingerprint).map(([relative]) => relative);
  }

  private static async ofAsync(file: string): Promise<string | null> {
    const entry = await FilePresence.entryAsync(file);
    if (Object.isNull(entry))
      return null;
    if (entry.isSymbolicLink())
      return `${Resources.linkFingerprintPrefix}${await readlink(file)}`;
    if (!entry.isFile())
      return Resources.folderFingerprint;
    const hash = createHash(Resources.fingerprintHash);
    const parts: AsyncIterable<Buffer> = createReadStream(file);
    for await (const part of parts)
      hash.update(part);
    return `${Resources.fileFingerprintPrefix}${hash.digest("hex")}`;
  }
}
