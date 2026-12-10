/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { afterEach, describe, test, vi } from "vitest";

import { FileState, GitStatus, GitStatusEntries, LineCounts, StatusEntry } from "@noldova/git.protocol";

import { StatusPageMovedException } from "../../src/exceptions/status-page-moved.exception.ts";
import { StatusPages } from "../../src/models/status-pages.ts";
import { StatusEntries } from "../fixtures/status-entries.fixture.ts";

describe("StatusPages", () => {
  const entries = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"].map(t => StatusEntries.of(t, FileState.Unmodified, FileState.Modified));
  const size = JSON.stringify(entries[0]?.toJson()).length + 1;
  const status = new GitStatus("main", null, null, entries, true, "f1", null, null, 2, null);

  const other = (fingerprint: string): GitStatus => new GitStatus("main", null, null, entries, true, fingerprint, null, null, 2, null);
  const counted = entries.map(t => new StatusEntry(t.path, undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, new LineCounts(3, 1)));

  afterEach(() => {
    vi.useRealTimers();
  });

  test("lets a status go once no read or page has used it for the idle time, and forgets a folder with none left", () => {
    let now = 0;
    const pages = new StatusPages(size * 2.5, 4, 30_000, () => now);
    pages.firstOf("/r", status, true);
    pages.firstOf("/s", other("f2"), false);

    now = 20_000;
    const used = pages.pageAt("/r", "f1", 2);
    now = 31_000;
    const folders = [...pages.folders];
    const late = (): GitStatusEntries => pages.pageAt("/s", "f2", 2);
    assert.throws(late, StatusPageMovedException);
    const kept = [...pages.folders];
    now = 51_000;
    assert.throws(() => pages.pageAt("/r", "f1", 2), StatusPageMovedException);

    assert.deepEqual([used, folders, kept, pages.folders], [new GitStatusEntries(entries.slice(2, 4), true), ["/r", "/s"], ["/r"], []]);
    pages.dispose();
  });

  test("lets idle statuses go on a timer when no read comes, keeping one timer while any is held, and lets all go when disposed", () => {
    vi.useFakeTimers();
    const pages = new StatusPages(size * 2.5, 4, 30_000);
    pages.firstOf("/r", status, true);
    pages.firstOf("/s", other("f2"), false);
    const timers = vi.getTimerCount();

    vi.advanceTimersByTime(20_000);
    pages.pageAt("/r", "f1", 2);
    vi.advanceTimersByTime(10_000);
    const afterFirst = [[...pages.folders], vi.getTimerCount()];
    vi.advanceTimersByTime(30_000);
    const afterSecond = [[...pages.folders], vi.getTimerCount()];
    pages.firstOf("/r", status, true);
    pages.dispose();
    pages.dispose();

    assert.deepEqual([timers, afterFirst, afterSecond, pages.folders, vi.getTimerCount()], [1, [["/r"], 1], [[], 0], [], 0]);
  });

  test("answers a status that fits one page as it is, and holds no pages of it", () => {
    const pages = new StatusPages(size * entries.length);

    assert.equal(pages.firstOf("/r", status, true), status);
    assert.throws(() => pages.pageAt("/r", "f1", 0), StatusPageMovedException);
  });

  test("cuts a status past the page's size into pages of whole entries, the first with the status, the rest by fingerprint and offset", () => {
    const pages = new StatusPages(size * 2.5);
    const first = pages.firstOf("/r", status, true);

    assert.deepEqual(first, new GitStatus("main", null, null, entries.slice(0, 2), true, "f1", null, null, 2, null, true));
    assert.deepEqual([pages.pageAt("/r", "f1", 2), pages.pageAt("/r", "f1", 2), pages.pageAt("/r", "f1", 4)],
      [new GitStatusEntries(entries.slice(2, 4), true), new GitStatusEntries(entries.slice(2, 4), true), new GitStatusEntries(entries.slice(4), false)]);
  });

  test("keeps answering a status's pages after its last page, since another reader may page through the same status", () => {
    const pages = new StatusPages(size * 2.5);
    pages.firstOf("/r", status, true);
    pages.pageAt("/r", "f1", 4);

    assert.deepEqual([pages.pageAt("/r", "f1", 2), pages.pageAt("/r", "f1", 5)], [new GitStatusEntries(entries.slice(2, 4), true), new GitStatusEntries([], false)]);
  });

  test("keeps answering a status's pages while later reads of other fingerprints come in, up to the statuses it keeps", () => {
    const pages = new StatusPages(size * 2.5, 3);
    pages.firstOf("/r", status, true);
    pages.firstOf("/r", other("f2"), false);
    pages.firstOf("/r", other("f3"), true);

    assert.deepEqual([pages.pageAt("/r", "f1", 4), pages.pageAt("/r", "f2", 4), pages.pageAt("/r", "f3", 4)].map(t => t.entries.length), [1, 1, 1]);
    pages.firstOf("/r", other("f4"), true);
    assert.throws(() => pages.pageAt("/r", "f1", 2), StatusPageMovedException);
    assert.equal(pages.pageAt("/r", "f2", 4).entries.length, 1);
  });

  test("answers a fingerprint's pages from its counted status, read before or after the uncounted one, and holds a status read again only once", () => {
    const pages = new StatusPages(size * 2.5, 2);
    const withCounts = new GitStatus("main", null, null, counted, true, "f1", null, null, 2, null);
    pages.firstOf("/r", withCounts, true);
    pages.firstOf("/r", status, false);
    pages.firstOf("/r", status, false);

    assert.deepEqual(pages.pageAt("/r", "f1", 4), new GitStatusEntries(counted.slice(4), false));
    const later = new StatusPages(size * 2.5, 2);
    later.firstOf("/r", status, false);
    assert.deepEqual(later.pageAt("/r", "f1", 4), new GitStatusEntries(entries.slice(4), false));
    later.firstOf("/r", withCounts, true);
    assert.deepEqual(later.pageAt("/r", "f1", 4), new GitStatusEntries(counted.slice(4), false));
  });

  test("puts an entry larger than a page in a page of its own, so every page moves the offset on", () => {
    const pages = new StatusPages(1);

    assert.deepEqual([pages.firstOf("/r", status, true).entries, pages.pageAt("/r", "f1", 3)], [entries.slice(0, 1), new GitStatusEntries(entries.slice(3, 4), true)]);
  });

  test("refuses as moved a page of another fingerprint or folder, or past the end, and every page once a read fits one page", () => {
    const pages = new StatusPages(size * 2.5);
    pages.firstOf("/r", status, true);

    assert.throws(() => pages.pageAt("/r", "f2", 2), StatusPageMovedException);
    assert.throws(() => pages.pageAt("/other", "f1", 2), StatusPageMovedException);
    assert.throws(() => pages.pageAt("/r", "f1", 6), StatusPageMovedException);
    pages.firstOf("/r", new GitStatus("main", null, null, entries.slice(0, 1), false, "f1", null, null), false);
    assert.throws(() => pages.pageAt("/r", "f1", 2), StatusPageMovedException);
  });
});
