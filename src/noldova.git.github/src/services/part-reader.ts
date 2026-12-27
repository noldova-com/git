/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import type { IModuleLog } from "@noldova/desktop.runtime";
import { HostingArgumentException, HostingFieldException } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

// Reads the parts of an answer that may be odd on their own, and logs the name of each field it couldn't read once, never its value.
export class PartReader {
  private readonly log: IModuleLog;
  private readonly noted: Set<string> = new Set();

  public constructor(log: IModuleLog) {
    this.log = log;
  }

  public static fieldOf(error: unknown): string | null {
    const path: string | null = error instanceof JsonException ? error.path : error instanceof HostingFieldException ? error.field
      : error instanceof HostingArgumentException ? error.parameterName : null;
    return path?.replace(Resources.pathDetailPattern, "") ?? null;
  }

  public read<T, F>(read: () => T, fallback: F): T | F {
    try {
      return read();
    }
    catch (error) {
      const field: string | null = PartReader.fieldOf(error);
      if (Object.isNull(field))
        throw error;
      if (!this.noted.has(field)) {
        this.noted.add(field);
        this.log.write(Resources.formatPartUnread(field));
      }
      return fallback;
    }
  }
}
