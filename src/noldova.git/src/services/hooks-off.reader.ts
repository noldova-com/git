/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import type { IRuntimePartContext } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";
import { ConfiguredHooksReader } from "./configured-hooks.reader.ts";
import { FilePresence } from "./file-presence.ts";
import type { ProgramRunner } from "./program-runner.ts";

// Reads the settings that switch every hook off for a command the module starts by itself: those of the configuration one by one, those of a folder by naming the module's
// own empty one.
export class HooksOffReader {
  private readonly context: Pick<IRuntimePartContext, "getWorkFolderAsync">;
  private readonly hooks: ConfiguredHooksReader;

  public constructor(runner: ProgramRunner, context: Pick<IRuntimePartContext, "getWorkFolderAsync">) {
    this.context = context;
    this.hooks = new ConfiguredHooksReader(runner);
  }

  // Answers null when they can't all be switched off.
  public async readAsync(top: string, signal?: AbortSignal): Promise<readonly string[] | null> {
    const off = (await this.hooks.readAsync(top, signal))?.toOffOptions() ?? null;
    const noHooks = Object.isNull(off) ? null : await this.makeNoHooksAsync();
    return Object.isNull(off) || Object.isNull(noHooks) ? null : [...off, Resources.configOption, Resources.formatSetting(Resources.hooksPathSetting, noHooks)];
  }

  // Makes the empty hooks folder, or answers null when the system can't.
  private async makeNoHooksAsync(): Promise<string | null> {
    try {
      const folder = path.join(await this.context.getWorkFolderAsync(), Resources.noHooksFolder);
      await mkdir(folder, { recursive: true });
      return folder;
    } catch (error) {
      if (FilePresence.isUnreadable(error))
        return null;
      throw error;
    }
  }
}
