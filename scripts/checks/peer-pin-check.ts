/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { Resources } from "../resources.ts";
import { type JsonObject, JsonValue } from "../services/json-value.ts";

export class PeerPinCheck {
  private readonly root: string;
  private readonly report: (line: string) => void;

  public constructor(root: string, report: (line: string) => void) {
    this.root = root;
    this.report = report;
  }

  public async runAsync(): Promise<boolean> {
    const manifest = await this.readAsync(Resources.manifestFile);
    const pins = new Set(Resources.rootPinFields.flatMap(t => PeerPinCheck.keysOf(manifest[t])));
    const packages = JsonValue.child(await this.readAsync(Resources.lockFile), Resources.lockPackagesField, Resources.lockFile);
    const unpinned = new Set<string>();
    for (const [key, entry] of Object.entries(packages).filter(([t]) => t.startsWith(Resources.lockModulesPrefix)))
      for (const peer of PeerPinCheck.keysOf(JsonValue.object(entry, key)[Resources.peersField]).filter(t => t.startsWith(Resources.noldovaPrefix))) {
        const locked = packages[`${Resources.lockModulesPrefix}${peer}`];
        if (!JsonValue.isObject(locked) || pins.has(peer) || unpinned.has(peer))
          continue;
        unpinned.add(peer);
        this.report(Resources.formatPeerUnpinned(peer, key.slice(Resources.lockModulesPrefix.length), JsonValue.text(locked, Resources.versionField, peer)));
      }
    return unpinned.size === 0;
  }

  private static keysOf(value: unknown): readonly string[] {
    return JsonValue.isObject(value) ? Object.keys(value) : [];
  }

  private async readAsync(file: string): Promise<JsonObject> {
    return JsonValue.object(JsonValue.parseFile(file, await readFile(path.join(this.root, file), Resources.encoding)), file);
  }
}
