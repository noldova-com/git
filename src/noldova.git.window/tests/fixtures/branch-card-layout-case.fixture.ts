/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ThemeMode } from "@noldova/ui.components.angular";

export class BranchCardLayoutCase {
  public static readonly longBranch: string = "sample/1234-a-branch-whose-name-is-far-too-long-for-the-card-to-show-whole";

  public readonly kind: "long" | "short";
  public readonly mode: ThemeMode;
  public readonly forcedColors: "none" | "active";
  public readonly width: string;

  public constructor(kind: "long" | "short", mode: ThemeMode, forcedColors: "none" | "active", width: string) {
    this.kind = kind;
    this.mode = mode;
    this.forcedColors = forcedColors;
    this.width = width;
  }

  public get branch(): string {
    return this.kind === "long" ? BranchCardLayoutCase.longBranch : "main";
  }

  public get truncates(): boolean {
    return this.kind === "long" && this.width === "25rem";
  }
}
