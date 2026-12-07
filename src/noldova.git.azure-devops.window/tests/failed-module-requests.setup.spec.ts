/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { ModuleLoads } from "./fixtures/module-loads.fixture.ts";

describe("failed module request setup", () => {
  it("prints a module request the browser refuses once, with when it failed, its network error and its URL", async () => {
    const url: string = ModuleLoads.refusedAt("module");

    expect(await ModuleLoads.failedLoadAsync(url)).toBe("error");

    await expect.poll(() => ModuleLoads.printedForAsync(url)).toHaveLength(1);
    const printed: readonly string[] = await ModuleLoads.printedForAsync(url);
    expect(printed[0]).toMatch(/^Failed module request at \d{4}-\d\d-\d\dT[\d:.]+Z: net::ERR_[A-Z_]+ http:/u);
  });

  it("prints a module the test server answers with an error status once, with when, its status, its type and its URL, and not the cancel the browser reports before a later failure", async () => {
    const url: string = new URL(`/tests/missing-module-${crypto.randomUUID()}.js`, location.origin).href;
    const later: string = ModuleLoads.refusedAt("later");

    expect(await ModuleLoads.failedLoadAsync(url)).toBe("error");
    expect(await ModuleLoads.failedLoadAsync(later)).toBe("error");
    await expect.poll(() => ModuleLoads.printedForAsync(later)).toHaveLength(1);

    const printed: readonly string[] = await ModuleLoads.printedForAsync(url);
    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/^Failed module response at \d{4}-\d\d-\d\dT[\d:.]+Z: [45]\d\d /u);
  });

  it("prints a module the test server answers with a page rather than JavaScript once, with its status and its type, and not the cancel the browser reports before a later failure", async () => {
    const id: string = crypto.randomUUID();
    const page: URL = new URL(location.href);
    page.searchParams.set("module", id);
    const later: string = ModuleLoads.refusedAt("later");

    expect(await ModuleLoads.failedLoadAsync(page.href)).toBe("error");
    expect(await ModuleLoads.failedLoadAsync(later)).toBe("error");
    await expect.poll(() => ModuleLoads.printedForAsync(later)).toHaveLength(1);

    const printed: readonly string[] = (await ModuleLoads.failureLinesAsync()).filter(t => t.includes(`module=${id}`));
    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/^Failed module response at \S+: 200 text\/html/u);
  });

  it("prints nothing for a refused request that is not a module's, such as a fetch, which the browser reports before a later module's", async () => {
    const fetched: string = ModuleLoads.refusedAt("fetch");
    const module: string = ModuleLoads.refusedAt("module");

    await expect(fetch(fetched)).rejects.toThrow(TypeError);
    expect(await ModuleLoads.failedLoadAsync(module)).toBe("error");
    await expect.poll(() => ModuleLoads.printedForAsync(module)).toHaveLength(1);

    expect(await ModuleLoads.printedForAsync(fetched)).toEqual([]);
  });
});
