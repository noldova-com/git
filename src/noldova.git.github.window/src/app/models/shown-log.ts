/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { ArrayVirtualListSource } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import { LogBlock } from "./log-block.ts";
import { LogLine } from "./log-line.ts";

export class ShownLog {
  public readonly isEnd: boolean;
  public readonly blocks: readonly LogBlock[];
  public readonly source: ArrayVirtualListSource<LogBlock> | null;

  public constructor(log: HostStepLog) {
    this.isEnd = log.outcome === StepLogOutcome.End;
    const texts: readonly string[] = log.text?.split(Resources.logLineSeparator) ?? [];
    const errors: ReadonlySet<number> = new Set(log.errorLines);
    const blocks: LogBlock[] = [];
    for (let start: number = 0; start < texts.length; start += Resources.logBlockLines)
      blocks.push(new LogBlock(String(start), texts.slice(start, start + Resources.logBlockLines)
        .map((text, index) => new LogLine(this.isEnd ? null : start + index + 1, text, errors.has(start + index + 1)))));
    this.blocks = blocks;
    this.source = blocks.length > Resources.logWholeBlocks
      ? new ArrayVirtualListSource(blocks, t => t.key, Resources.logBlockLines * Resources.logLineHeight) : null;
  }
}
