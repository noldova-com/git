/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { afterAll, afterEach, beforeAll, describe, test } from "vitest";

import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { GeneratedChanges } from "../fixtures/generated-changes.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("LinesWriter for each change of generated files with mixed line endings", () => {
  let template: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const breaks: readonly string[] = ["\n", "\r\n"];
  test.each(["", "\uFEFF"].flatMap(mark => [true, false].map(endsWithBreak => ({ mark, breaks, endsWithBreak }))))(
    "stages each change's lines alone, to the exact bytes meant, and then unstages them, %j",
    async ({ mark, endsWithBreak }) => {
      await new GeneratedChanges(template, cleanUps).checkAsync(mark, breaks, endsWithBreak);
    });
});
