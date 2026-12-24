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
import { LogPoint } from "./log-point.ts";

export class ShownLog {
  private readonly texts: readonly string[];

  public readonly isEnd: boolean;
  public readonly start: LogPoint = new LogPoint(0, 0);
  public readonly end: LogPoint;
  public readonly blocks: readonly LogBlock[];
  public readonly source: ArrayVirtualListSource<LogBlock> | null;

  public constructor(text: string, errorLines: readonly number[], isEnd: boolean) {
    this.isEnd = isEnd;
    const texts: readonly string[] = text.split(Resources.logLineSeparator);
    this.texts = texts;
    this.end = new LogPoint(texts.length - 1, text.length - text.lastIndexOf(Resources.logLineSeparator) - 1);
    const errors: ReadonlySet<number> = new Set(errorLines);
    const blocks: LogBlock[] = [];
    for (let start: number = 0; start < texts.length; start += Resources.logBlockLines)
      blocks.push(new LogBlock(String(start), texts.slice(start, start + Resources.logBlockLines)
        .map((line, index) => new LogLine(start + index, line, errors.has(start + index + 1), !isEnd))));
    this.blocks = blocks;
    this.source = blocks.length > Resources.logWholeBlocks
      ? new ArrayVirtualListSource(blocks, t => t.key, Resources.logBlockLines * Resources.logLineHeight) : null;
  }

  public textBetween(one: LogPoint, other: LogPoint): string {
    const first: LogPoint = one.isAfter(other) ? other : one;
    const last: LogPoint = one.isAfter(other) ? one : other;
    const lines: string[] = this.texts.slice(first.line, last.line + 1);
    const ended: string = lines.map((t, index) => index === last.line - first.line ? t.slice(0, last.offset) : t).join(Resources.logLineSeparator);
    return ended.slice(first.offset);
  }

  public static of(log: HostStepLog | null): ShownLog | null {
    return Object.isNull(log) || Object.isNull(log.text) ? null : new ShownLog(log.text, log.errorLines, log.outcome === StepLogOutcome.End);
  }
}
