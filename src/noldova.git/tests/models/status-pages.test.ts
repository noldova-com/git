/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FileState, GitStatus, GitStatusEntries } from "@noldova/git.protocol";

import { StatusPageMovedException } from "../../src/exceptions/status-page-moved.exception.ts";
import { StatusPages } from "../../src/models/status-pages.ts";
import { StatusEntries } from "../fixtures/status-entries.fixture.ts";

describe("StatusPages", () => {
  const entries = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"].map(t => StatusEntries.of(t, FileState.Unmodified, FileState.Modified));
  const size = JSON.stringify(entries[0]?.toJson()).length + 1;
  const status = new GitStatus("main", null, null, entries, true, "f1", null, null, 2, null);

  test("answers a status that fits one page as it is, and holds no pages of it", () => {
    const pages = new StatusPages(size * entries.length);

    assert.equal(pages.firstOf("/r", status), status);
    assert.throws(() => pages.pageAt("/r", "f1", 0), StatusPageMovedException);
  });

  test("cuts a status past the page's size into pages of whole entries, the first with the status, the rest by fingerprint and offset", () => {
    const pages = new StatusPages(size * 2.5);
    const first = pages.firstOf("/r", status);

    assert.deepEqual(first, new GitStatus("main", null, null, entries.slice(0, 2), true, "f1", null, null, 2, null, true));
    assert.deepEqual([pages.pageAt("/r", "f1", 2), pages.pageAt("/r", "f1", 2), pages.pageAt("/r", "f1", 4)],
      [new GitStatusEntries(entries.slice(2, 4), true), new GitStatusEntries(entries.slice(2, 4), true), new GitStatusEntries(entries.slice(4), false)]);
  });

  test("lets the status go once its last page is answered, so any page of it after that fails as moved", () => {
    const pages = new StatusPages(size * 2.5);
    pages.firstOf("/r", status);
    pages.pageAt("/r", "f1", 4);

    assert.throws(() => pages.pageAt("/r", "f1", 2), StatusPageMovedException);
    assert.throws(() => pages.pageAt("/r", "f1", 4), StatusPageMovedException);
  });

  test("answers an empty last page at the end of a held status, a caller holding every entry, then lets the status go", () => {
    const pages = new StatusPages(size * 2.5);
    pages.firstOf("/r", status);

    assert.deepEqual(pages.pageAt("/r", "f1", 5), new GitStatusEntries([], false));
    assert.throws(() => pages.pageAt("/r", "f1", 5), StatusPageMovedException);
  });

  test("puts an entry larger than a page in a page of its own, so every page moves the offset on", () => {
    const pages = new StatusPages(1);

    assert.deepEqual([pages.firstOf("/r", status).entries, pages.pageAt("/r", "f1", 3)], [entries.slice(0, 1), new GitStatusEntries(entries.slice(3, 4), true)]);
  });

  test("refuses as moved a page of another fingerprint or folder, or past the end, and a page of a status a later read replaced", () => {
    const pages = new StatusPages(size * 2.5);
    pages.firstOf("/r", status);

    assert.throws(() => pages.pageAt("/r", "f2", 2), StatusPageMovedException);
    assert.throws(() => pages.pageAt("/other", "f1", 2), StatusPageMovedException);
    assert.throws(() => pages.pageAt("/r", "f1", 6), StatusPageMovedException);
    pages.firstOf("/r", new GitStatus("main", null, null, entries.slice(0, 1), false, "f1", null, null));
    assert.throws(() => pages.pageAt("/r", "f1", 2), StatusPageMovedException);
  });
});
