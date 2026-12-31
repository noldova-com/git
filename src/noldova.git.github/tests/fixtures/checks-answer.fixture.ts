/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

type Row = Readonly<Record<string, unknown>>;

// GitHub's answers about a commit's statuses, and any of its counted lists in pages of 100.
export class ChecksAnswer {
  public static status(id: number, state: string, updatedAt: string): Row {
    return { id, state, updated_at: updatedAt };
  }

  public static statuses(...rows: readonly Row[]): Row {
    return { state: "pending", total_count: rows.length, statuses: rows };
  }

  public static pageOf(field: string, rows: readonly Row[]): (query: URLSearchParams) => Row {
    return query => {
      assert.equal(query.get("per_page"), "100");
      const page = Number(query.get("page") ?? 1);
      return { total_count: rows.length, [field]: rows.slice((page - 1) * 100, page * 100) };
    };
  }
}
