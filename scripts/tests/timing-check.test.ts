/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { RepositoryModule } from "../models/repository-module.ts";
import { TimingSelection } from "../models/timing-selection.ts";
import { Resources } from "../resources.ts";
import { ProcessRunner } from "../services/process-runner.ts";
import { TimingCheck } from "../services/timing-check.ts";

type Run = Readonly<Record<string, number>>;

class ReportedRuns extends ProcessRunner {
  public readonly started: (readonly string[])[] = [];

  private readonly root: string;
  private readonly runs: readonly (Run | number)[];

  public constructor(root: string, runs: readonly (Run | number)[]) {
    super();
    this.root = root;
    this.runs = runs;
  }

  public override async runAsync(_program: string, parameters: readonly string[], folder: string): Promise<number> {
    const run = this.runs[this.started.length] ?? {};
    const at = parameters.findIndex(t => t.includes(Resources.timingFolder.join(path.sep)));
    this.started.push([path.relative(this.root, folder).replaceAll("\\", "/"), ...parameters.slice(at + 1)]);
    if (typeof run === "number")
      return run;
    const testResults = Object.entries(run).map(([file, time]) => ({ name: path.join(this.root, file), startTime: 5_000, endTime: 5_000 + time }));
    await writeFile((parameters[at] ?? "").replace(Resources.jsonOutputOption, ""), JSON.stringify({ testResults }));
    return 0;
  }
}

describe("TimingCheck", () => {
  const listed = "src/noldova.git/tests/listed.test.ts";
  const other = "src/noldova.git/tests/other.test.ts";
  let root: string;
  let lines: string[];

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "timing-check-"));
    await listAsync(listed);
    lines = [];
    vi.spyOn(console, "log").mockImplementation((t: unknown) => {
      lines.push(String(t));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  async function listAsync(...files: readonly string[]): Promise<void> {
    const rows = files.map(t => `| \`${t}\` | 3.0 s | Real git. |\n`).join("");
    await writeFile(path.join(root, "README.md"), `### Test files over 1 second\n\n| File | Time | Why |\n|---|---|---|\n${rows}\n## Next\n`);
  }

  async function writeAngularAsync(): Promise<void> {
    await mkdir(path.join(root, "node_modules/@angular/cli"), { recursive: true });
    await writeFile(path.join(root, "node_modules/@angular/cli/package.json"), JSON.stringify({ bin: { ng: "ng.js" } }));
  }

  async function checkAsync(runs: readonly (Run | number)[], selection: TimingSelection = TimingSelection.root): Promise<{ readonly exitCode: number; readonly started: readonly (readonly string[])[] }> {
    const runner = new ReportedRuns(root, runs);
    return { exitCode: await new TimingCheck(root, runner).runAsync(selection, 2), started: runner.started };
  }

  it("runs nothing a third time when both runs of every file are under, and then gives no time", async () => {
    const { exitCode, started } = await checkAsync([{ [listed]: 6_000, [other]: 666 }, { [listed]: 5_900, [other]: 1 }]);

    assert.equal(exitCode, 0);
    assert.deepEqual(started, [[""], [""]]);
    assert.equal(lines.length, 2);
    assert.equal(lines[0], `ok ${listed}: within its limit of 6.0 s in both runs, so it had no third.`);
    assert.match(lines[1] ?? "", /^Timing check: 2 test files, 0 failed\. 0 had 3 runs /);
  });

  it("gives a file whose two runs are both over its third run alone, and fails it with the median of the three", async () => {
    const { exitCode, started } = await checkAsync([{ [listed]: 6_100, [other]: 1 }, { [listed]: 9_000, [other]: 1 }, { [listed]: 7_000 }]);

    assert.equal(exitCode, 1);
    assert.deepEqual(started, [[""], [""], ["", listed]]);
    assert.equal(lines[0], `OVER ${listed}: median 7.0 s of 3 runs, against 6.0 s.`);
    assert.match(lines[1] ?? "", /^Timing check: 2 test files, 1 failed\. 1 had 3 runs /);
  });

  it("lets the third run decide either way when one run is under and one is over", async () => {
    for (const [first, second] of [[5_000, 7_000], [7_000, 5_000]] as const) {
      lines = [];
      const passed = await checkAsync([{ [listed]: first }, { [listed]: second }, { [listed]: 5_500 }]);
      const failed = await checkAsync([{ [listed]: first }, { [listed]: second }, { [listed]: 6_500 }]);

      assert.deepEqual([passed.exitCode, failed.exitCode], [0, 1]);
      assert.deepEqual(lines.filter(t => t.includes("median ")), [`ok ${listed}: median 5.5 s of 3 runs, against 6.0 s.`, `OVER ${listed}: median 6.5 s of 3 runs, against 6.0 s.`]);
    }
  });

  it("gives a file README doesn't list its median from two thirds of a second in either run, and fails it only over twice 1 second", async () => {
    await listAsync();
    for (const [times, started, exitCode, line] of [
      [[667, 1, 600], 3, 0, `ok ${other}: median 0.6 s of 3 runs, against 2.0 s.`],
      [[1, 667, 700], 3, 0, `ok ${other}: median 0.7 s of 3 runs, against 2.0 s.`],
      [[2_500, 2_600, 2_400], 3, 1, `OVER ${other}: median 2.5 s of 3 runs, against 2.0 s.`]
    ] as const) {
      lines = [];
      const ran = await checkAsync(times.map(t => ({ [other]: t })));

      assert.equal(ran.started.length, started);
      assert.equal(ran.exitCode, exitCode);
      assert.equal(lines[0], line);
    }
  });

  it("stops at a run that fails, whichever it is, with that run's exit code and no verdict", async () => {
    const over = { [listed]: 7_000 };
    for (const [index, runs] of [[3], [over, 4], [over, over, 5]].entries()) {
      const { exitCode, started } = await checkAsync(runs);

      assert.equal(exitCode, index + 3);
      assert.equal(started.length, index + 1);
    }
    assert.deepEqual(lines, []);
  });

  it("fails a file that one of its runs gives no time for, and names it", async () => {
    for (const [runs, times] of [
      [[{ [listed]: 1, [other]: 1 }, { [listed]: 1 }], 1],
      [[{ [listed]: 1 }, { [listed]: 1, [other]: 1 }], 1],
      [[{ [listed]: 1, [other]: 900 }, { [listed]: 1, [other]: 900 }, {}], 2]
    ] as const) {
      lines = [];
      const { exitCode } = await checkAsync(runs);

      assert.equal(exitCode, 1);
      assert.equal(lines[1], `NO TIME ${other}: ${String(times)} of its runs gave a time, so it can't be judged.`);
    }
  });

  it("fails a file of its suites that both runs leave out, and names it", async () => {
    const spec = `${RepositoryModule.all[0]?.windowFolder ?? ""}/tests/app/left-out.spec.ts`;
    for (const file of [other, spec]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "");
    }
    await writeAngularAsync();
    const noTime = (file: string): string => `NO TIME ${file}: 0 of its runs gave a time, so it can't be judged.`;
    for (const [selection, named] of [[TimingSelection.root, [other]], [TimingSelection.windows, [spec]], [TimingSelection.all, [spec, other]]] as const) {
      lines = [];
      const { exitCode } = await checkAsync([], selection);

      assert.equal(exitCode, 1);
      assert.deepEqual(lines.filter(t => t.startsWith("NO TIME")).sort(), named.map(noTime).sort());
    }
  });

  it("fails a listed file that no run has, only in the job that runs its suite", async () => {
    const spec = `${RepositoryModule.all[0]?.windowFolder ?? ""}/tests/gone.spec.ts`;
    await listAsync(listed, spec);

    const { exitCode } = await checkAsync([{ [other]: 1 }, { [other]: 1 }]);

    assert.equal(exitCode, 1);
    assert.equal(lines.length, 2);
    assert.match(lines[0] ?? "", new RegExp(`names ${listed}, which the run has no longer`));
  });

  it("runs a window part's files again by their paths in the part, and leaves out each suite that needs no third run", async () => {
    await listAsync();
    await writeAngularAsync();
    const folders = RepositoryModule.all.map(t => t.windowFolder);
    const last = folders.at(-1) ?? "";
    const spec = `${last}/tests/slow.spec.ts`;
    const whole = [{ [other]: 1 }, ...folders.map(t => t === last ? { [spec]: 1_500 } : { [`${t}/tests/quick.spec.ts`]: 1 })];

    const { exitCode, started } = await checkAsync([...whole, ...whole, { [spec]: 1_400 }], TimingSelection.all);

    assert.equal(exitCode, 0);
    assert.deepEqual(started, [[""], ...folders.map(t => [t]), [""], ...folders.map(t => [t]), [last, "--include", "tests/slow.spec.ts"]]);
    assert.equal(lines.at(-2), `ok ${spec}: median 1.5 s of 3 runs, against 2.0 s.`);
    assert.match(await readFile(path.join(root, ...Resources.timingFolder, `${path.basename(last)}-3.json`), "utf8"), /slow\.spec/);
  });
});
