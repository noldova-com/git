/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader, type JsonValue } from "@noldova/context.json";

import { GitHubUnreachableException } from "../exceptions/github-unreachable.exception.ts";
import type { GitHubRepository } from "../models/github-repository.ts";
import { SentAnswer } from "../models/sent-answer.ts";
import { Resources } from "../resources.ts";
import { AnswerText } from "./answer-text.ts";
import type { GitHubApi } from "./github-api.ts";

export class GitHubChange {
  private readonly api: GitHubApi;

  public constructor(api: GitHubApi) {
    this.api = api;
  }

  public async sendAsync(repository: GitHubRepository, path: string, token: string, signal: AbortSignal, method: string = Resources.postMethod,
    body: JsonObject | null = null): Promise<SentAnswer> {
    try {
      const response: Response = await this.api.sendAsync(repository.host, repository.pathOf(path), token, signal, method, body);
      if (!response.ok && response.status < Resources.firstServerErrorStatus)
        return new SentAnswer(response.status, await GitHubChange.reasonOf(response, signal));
      await response.body?.cancel();
      return new SentAnswer(response.status);
    }
    catch (error) {
      if (!(error instanceof GitHubUnreachableException))
        throw error;
      return new SentAnswer(null);
    }
    finally {
      this.api.outdate(repository.host, repository.path);
    }
  }

  private static detailsOf(answer: JsonReader): readonly string[] {
    if (!answer.hasField(Resources.graphErrorsField))
      return [];
    const errors: JsonValue = answer.readValue(Resources.graphErrorsField);
    return (Array.isArray(errors) ? errors : [errors]).map(t => GitHubChange.textOf(t)).filter(t => Object.isString(t));
  }

  private static textOf(detail: JsonValue): JsonValue {
    if (!Object.isPlainObject(detail))
      return detail;
    const reader: JsonReader = JsonReader.fromValue(detail);
    return reader.hasField(Resources.messageField) ? reader.readValue(Resources.messageField) : null;
  }

  private static async reasonOf(response: Response, signal: AbortSignal): Promise<string | null> {
    if (response.status === Resources.notFoundStatus) {
      await response.body?.cancel();
      return null;
    }
    let reason: string;
    try {
      const body: string | null = await AnswerText.readAsync(response, Resources.maximumRefusalBytes);
      if (Object.isNull(body))
        return null;
      const answer: JsonReader = JsonReader.parse(body);
      reason = [answer.readString(Resources.messageField), ...GitHubChange.detailsOf(answer)].join(Resources.reasonSeparator);
    }
    catch {
      signal.throwIfAborted();
      return null;
    }
    const plain: string = reason.replaceAll(Resources.controlCharacterPattern, " ").trim().slice(0, Resources.maximumReasonLength);
    return plain.length === 0 ? null : plain;
  }
}
