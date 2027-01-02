/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import type { TimingVerdict } from "./timing-verdict.ts";

export class TimingRecord {
  private readonly listed: ReadonlyMap<string, number>;
  private readonly factor: number;
  private readonly times: Map<string, number[]> = new Map();

  public constructor(listed: ReadonlyMap<string, number>, factor: number) {
    this.listed = listed;
    this.factor = factor;
  }

  public expect(files: readonly string[]): void {
    for (const file of files)
      this.times.set(file, this.times.get(file) ?? []);
  }

  public add(run: ReadonlyMap<string, number>): void {
    for (const [file, milliseconds] of run)
      this.times.set(file, [...this.times.get(file) ?? [], milliseconds]);
  }

  public filesToRunAgain(): readonly string[] {
    return [...this.times].filter(([file, times]) => times.length === Resources.timingFirstRuns && !this.isUnderInAll(file, times)).map(([file]) => file).toSorted();
  }

  public judge(includes: (file: string) => boolean): TimingVerdict {
    const lines: string[] = [];
    let failed = 0;
    let runAgain = 0;
    for (const [file, times] of [...this.times].toSorted(([left], [right]) => left < right ? -1 : 1)) {
      const limit = this.limit(file);
      if (times.length === Resources.timingRuns) {
        const median = TimingRecord.median(times);
        lines.push(Resources.formatTimingMedian(file, median, limit, median > limit));
        failed += Number(median > limit);
        runAgain++;
      }
      else if (times.length !== Resources.timingFirstRuns || !this.isUnderInAll(file, times)) {
        lines.push(Resources.formatTimingMissing(file, times.length));
        failed++;
      }
      else if (this.listed.has(file))
        lines.push(Resources.formatTimingUnder(file, limit));
    }
    for (const file of [...this.listed.keys()].filter(t => includes(t) && !this.times.has(t))) {
      lines.push(Resources.formatListedFileMissing(file).trimEnd());
      failed++;
    }
    lines.push(Resources.formatTimingSummary(this.times.size, failed, this.factor, runAgain));
    return { lines, isPassed: failed === 0 };
  }

  private limit(file: string): number {
    return (this.listed.get(file) ?? Resources.fileBudgetMilliseconds) * this.factor;
  }

  private isUnderInAll(file: string, times: readonly number[]): boolean {
    const limit = this.limit(file);
    return times.every(t => this.listed.has(file) ? t <= limit : t < Resources.listedFromMilliseconds);
  }

  private static median(times: readonly number[]): number {
    return times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0;
  }
}
