/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import type { ReportedHookContext, Reporter, TestCase, TestModule, TestSpecification, TestSuite, Vitest } from "vitest/node";

import { Resources } from "../resources.ts";
import { HeardModule } from "./heard-module.ts";

export default class StuckTestReporter implements Reporter {
  private readonly modules: Map<string, HeardModule> = new Map();
  private readonly unfinished: Map<string, TestSpecification> = new Map();
  private heard: number = performance.now();
  private vitest: Vitest | null = null;
  private timer: NodeJS.Timeout | null = null;

  public onInit(vitest: Vitest): void {
    this.vitest = vitest;
    this.timer = setInterval(() => this.check(), Resources.stuckCheckMilliseconds);
    this.timer.unref();
  }

  public onTestRunStart(specifications: readonly TestSpecification[]): void {
    for (const specification of specifications)
      this.unfinished.set(specification.moduleId, specification);
    this.heard = performance.now();
  }

  public onTestModuleQueued(testModule: TestModule): void {
    this.modules.set(testModule.id, new HeardModule(testModule, performance.now()));
    this.heard = performance.now();
  }

  public onTestModuleCollected(testModule: TestModule): void {
    this.hear(testModule);
  }

  public onTestModuleEnd(testModule: TestModule): void {
    this.modules.delete(testModule.id);
    this.unfinished.delete(testModule.moduleId);
    this.heard = performance.now();
  }

  public onTestSuiteReady(testSuite: TestSuite): void {
    this.hear(testSuite.module);
  }

  public onTestSuiteResult(testSuite: TestSuite): void {
    this.hear(testSuite.module);
  }

  public onTestCaseReady(testCase: TestCase): void {
    this.hear(testCase.module);
  }

  public onTestCaseResult(testCase: TestCase): void {
    this.hear(testCase.module);
  }

  public onHookStart(hook: ReportedHookContext): void {
    this.hear(StuckTestReporter.moduleOf(hook.entity));
  }

  public onHookEnd(hook: ReportedHookContext): void {
    this.hear(StuckTestReporter.moduleOf(hook.entity));
  }

  public onTestRunEnd(): void {
    this.stop();
    this.modules.clear();
    this.unfinished.clear();
  }

  private static moduleOf(entity: TestCase | TestSuite | TestModule): TestModule {
    return entity.type === Resources.moduleEntityType ? entity : entity.module;
  }

  private static nextTest(testModule: TestModule): TestCase | undefined {
    return [...testModule.children.allTests(Resources.pendingTestState)].find(t => Resources.runModes.includes(t.options.mode));
  }

  private static isQuiet(module: HeardModule, now: number): boolean {
    if (!module.isLoaded)
      return now - module.heard > Resources.stuckLoadMilliseconds;
    const testLimit: number = StuckTestReporter.nextTest(module.module)?.options.timeout ?? module.module.project.config.testTimeout;
    const hookLimit: number = module.module.project.config.hookTimeout;
    return now - module.heard > Math.max(testLimit, hookLimit) + Resources.stuckMarginMilliseconds;
  }

  private static nameOf(testModule: TestModule): string {
    const next: TestCase | undefined = StuckTestReporter.nextTest(testModule);
    return Object.isUndefined(next) ? testModule.relativeModuleId : Resources.formatStuckTest(testModule.relativeModuleId, next.fullName);
  }

  private hear(testModule: TestModule): void {
    this.heard = performance.now();
    const module: HeardModule | undefined = this.modules.get(testModule.id);
    if (Object.isUndefined(module))
      return;
    module.heard = performance.now();
    module.isLoaded = true;
  }

  private check(): void {
    const now: number = performance.now();
    const quiet: readonly string[] = [...this.modules.values()].filter(t => StuckTestReporter.isQuiet(t, now)).map(t => StuckTestReporter.nameOf(t.module));
    const stuck: readonly string[] = quiet.length === 0 && this.isSilent(now)
      ? [...this.unfinished.values()].map(t => path.relative(t.project.config.root, t.moduleId).replaceAll(path.sep, Resources.pathSeparator))
      : quiet;
    if (stuck.length === 0 || Object.isNull(this.vitest))
      return;
    this.stop();
    console.error(Resources.formatStuckTests(stuck, Resources.stuckMarginMilliseconds, Resources.stuckLoadMilliseconds));
    process.exitCode = Resources.failureExitCode;
    void this.vitest.exit(true);
  }

  private isSilent(now: number): boolean {
    return this.modules.size === 0 && this.unfinished.size > 0 && now - this.heard > Resources.stuckLoadMilliseconds;
  }

  private stop(): void {
    if (!Object.isNull(this.timer))
      clearInterval(this.timer);
    this.timer = null;
  }
}
