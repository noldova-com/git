/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readlink } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import type { DatabaseFiles } from "../models/database-files.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { FilePresence } from "./file-presence.ts";

// What each path holds, as a short text that differs when its name as its folder lists it, its kind, a file's
// content or owner-execute bit, or a link's target changes, or null when nothing is there, so a later read tells
// whether a path changed since. A path that can't be read, or holds anything but a file, a folder or a link, reads
// as unread, which always counts as changed.
export class PathFingerprints {
  public static async readAsync(top: string, paths: readonly string[], appDatabases: AppDatabases, signal?: AbortSignal): Promise<ReadonlyMap<string, string | null>> {
    const databases = await appDatabases.listAsync();
    const read = new Map<string, string | null>();
    const listings = new Map<string, readonly string[]>();
    for (const relative of paths)
      read.set(relative, await PathFingerprints.ofAsync(path.join(top, relative), listings, databases, signal));
    return read;
  }

  public static async changedAsync(top: string, before: ReadonlyMap<string, string | null>, databases: AppDatabases, signal?: AbortSignal): Promise<readonly string[]> {
    const now = await PathFingerprints.readAsync(top, [...before.keys()], databases, signal);
    signal?.throwIfAborted();
    return [...before]
      .filter(([relative, fingerprint]) => fingerprint === Resources.unreadFingerprint || now.get(relative) !== fingerprint)
      .map(([relative]) => relative);
  }

  private static async ofAsync(file: string, listings: Map<string, readonly string[]>, databases: DatabaseFiles, signal?: AbortSignal): Promise<string | null> {
    try {
      signal?.throwIfAborted();
      const entry = await FilePresence.entryAsync(file);
      if (Object.isNull(entry))
        return null;
      const name = await PathFingerprints.listedNameAsync(file, listings);
      if (entry.isSymbolicLink())
        return Resources.formatPathFingerprint(Resources.linkFingerprintKind, name, await readlink(file));
      if (entry.isDirectory())
        return Resources.formatPathFingerprint(Resources.folderFingerprintKind, name, "");
      if (!entry.isFile() || databases.includes(await lstat(file, { bigint: true })))
        return Resources.unreadFingerprint;
      const hash = createHash(Resources.fingerprintHash);
      const parts: AsyncIterable<Buffer> = createReadStream(file, { signal });
      for await (const part of parts)
        hash.update(part);
      return Resources.formatPathFingerprint(Resources.formatFileFingerprintKind(entry.mode & Resources.ownerExecuteMode), name, hash.digest("hex"));
    } catch (error) {
      // A path the file system won't read, or a read the signal cut short, never fails the caller: it counts as changed.
      if (FilePresence.isUnreadable(error) || signal?.aborted === true)
        return Resources.unreadFingerprint;
      throw error;
    }
  }

  // The names the path's folder lists that match it once case is ignored: on a file system that ignores case the
  // listed name can differ from the name asked for, so a rename by case alone changes the fingerprint.
  private static async listedNameAsync(file: string, listings: Map<string, readonly string[]>): Promise<string> {
    const folder = path.dirname(file);
    const name = path.basename(file);
    const listing = listings.get(folder) ?? await readdir(folder);
    listings.set(folder, listing);
    return listing.filter(t => t.toLowerCase() === name.toLowerCase()).join(Resources.posixSeparator);
  }
}
