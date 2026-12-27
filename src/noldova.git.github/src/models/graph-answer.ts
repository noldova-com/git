/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { PullRequestReadFailure } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class GraphAnswer {
  private readonly data: JsonReader;
  private readonly failures: ReadonlyMap<unknown, PullRequestReadFailure>;

  public constructor(answer: JsonReader) {
    this.data = answer.readObject(Resources.dataField);
    this.failures = new Map(GraphAnswer.errorsOf(answer).map(t => [GraphAnswer.placeOf(t), GraphAnswer.failureOf(t)]));
  }

  public failureAt(alias: string): PullRequestReadFailure | null {
    return this.failures.get(alias) ?? null;
  }

  public at(alias: string): JsonReader {
    return this.data.readObject(alias);
  }

  public static isRateLimited(answer: JsonReader, isLimitSpent: boolean): boolean {
    const errors: readonly JsonReader[] = GraphAnswer.errorsOf(answer);
    return isLimitSpent && errors.length > 0 && !GraphAnswer.hasData(answer)
      || errors.some(t => Resources.graphRateLimitedTypes.includes(GraphAnswer.typeOf(t) ?? ""));
  }

  public static isSecondaryLimited(answer: JsonReader): boolean {
    return GraphAnswer.errorsOf(answer).some(t => t.hasField(Resources.messageField)
      && Resources.rateLimitedPattern.test(t.readNullableString(Resources.messageField) ?? ""));
  }

  private static hasData(answer: JsonReader): boolean {
    return answer.hasField(Resources.dataField) && !Object.isNull(answer.readNullableObject(Resources.dataField));
  }

  private static errorsOf(answer: JsonReader): readonly JsonReader[] {
    return answer.hasField(Resources.errorsField) ? answer.readObjectArray(Resources.errorsField) : [];
  }

  private static typeOf(error: JsonReader): string | null {
    return error.hasField(Resources.typeField) ? error.readNullableString(Resources.typeField) : null;
  }

  private static placeOf(error: JsonReader): unknown {
    const path: unknown = error.hasField(Resources.pathField) ? error.readValue(Resources.pathField) : null;
    return Array.isArray(path) ? path[0] : null;
  }

  private static failureOf(error: JsonReader): PullRequestReadFailure {
    const type: string | null = GraphAnswer.typeOf(error);
    return !Object.isNull(type) && Resources.graphNotFoundTypes.includes(type) ? PullRequestReadFailure.NotFound : PullRequestReadFailure.Unavailable;
  }
}
