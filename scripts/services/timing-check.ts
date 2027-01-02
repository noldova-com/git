/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import type { RepositoryModule } from "../models/repository-module.ts";
import { TestFiles } from "../models/test-files.ts";
import { TestTimes } from "../models/test-times.ts";
import { TimingRecord } from "../models/timing-record.ts";
import type { TimingSelection } from "../models/timing-selection.ts";
import { Resources } from "../resources.ts";
import { PackageBinary } from "./package-binary.ts";
import type { ProcessRunner } from "./process-runner.ts";

export class TimingCheck {
  private readonly root: string;
  private readonly runner: ProcessRunner;
  private readonly folder: string;

  public constructor(root: string, runner: ProcessRunner) {
    this.root = root;
    this.runner = runner;
    this.folder = path.join(root, ...Resources.timingFolder);
  }

  public async runAsync(selection: TimingSelection, factor: number): Promise<number> {
    const record = new TimingRecord(await TestTimes.readListedAsync(this.root), factor);
    const patterns = [...selection.runsRoot ? Resources.rootTestPatterns : [], ...selection.windows.map(t => `${t.windowFolder}${Resources.pathSeparator}${Resources.windowTestPattern}`)];
    record.expect(await TestFiles.readAsync(this.root, patterns));
    await rm(this.folder, { recursive: true, force: true });
    await mkdir(this.folder, { recursive: true });
    for (let run = 1; run <= Resources.timingFirstRuns; run++) {
      const ran = await this.runSuitesAsync(selection, run, record, null);
      if (ran !== Resources.successExitCode)
        return ran;
    }
    const ran = await this.runSuitesAsync(selection, Resources.timingRuns, record, record.filesToRunAgain());
    if (ran !== Resources.successExitCode)
      return ran;
    const verdict = record.judge(t => selection.includes(t));
    for (const line of verdict.lines)
      console.log(line);
    return verdict.isPassed ? Resources.successExitCode : Resources.failureExitCode;
  }

  private async runSuitesAsync(selection: TimingSelection, run: number, record: TimingRecord, files: readonly string[] | null): Promise<number> {
    const windowFolders = selection.windows.map(t => `${t.windowFolder}${Resources.pathSeparator}`);
    const rootFiles = files?.filter(t => !windowFolders.some(w => t.startsWith(w))) ?? null;
    if (selection.runsRoot && rootFiles?.length !== 0) {
      const ran = await this.runRootAsync(run, record, rootFiles ?? []);
      if (ran !== Resources.successExitCode)
        return ran;
    }
    for (const [index, module] of selection.windows.entries()) {
      const folder = windowFolders[index] ?? "";
      const specs = files?.filter(t => t.startsWith(folder)).map(t => t.slice(folder.length)) ?? null;
      if (specs?.length === 0)
        continue;
      const ran = await this.runWindowAsync(module, run, record, specs ?? []);
      if (ran !== Resources.successExitCode)
        return ran;
    }
    return Resources.successExitCode;
  }

  private async runRootAsync(run: number, record: TimingRecord, files: readonly string[]): Promise<number> {
    const report = path.join(this.folder, Resources.formatTimingReport(Resources.rootSuiteName, run));
    return await this.runReportedAsync([...Resources.timingVitestRun, `${Resources.jsonOutputOption}${report}`, ...files], this.root, report, record);
  }

  private async runWindowAsync(module: RepositoryModule, run: number, record: TimingRecord, specs: readonly string[]): Promise<number> {
    const directory = path.join(this.root, module.windowFolder);
    const report = path.join(this.folder, Resources.formatTimingReport(path.basename(module.windowFolder), run));
    await rm(path.join(this.root, Resources.nodeModulesFolder, Resources.viteCacheFolder), { recursive: true, force: true });
    const angular = await PackageBinary.locateAsync(directory, Resources.angularCliPackage, Resources.angularCliCommand);
    return await this.runReportedAsync([angular, ...Resources.timingAngularTest, report, ...specs.flatMap(t => [Resources.includeOption, t])], directory, report, record);
  }

  private async runReportedAsync(parameters: readonly string[], directory: string, report: string, record: TimingRecord): Promise<number> {
    const ran = await this.runner.runAsync(process.execPath, parameters, directory);
    if (ran === Resources.successExitCode)
      record.add(await TestTimes.readAsync(this.root, path.relative(this.root, report)));
    return ran;
  }
}
