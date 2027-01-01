/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import "@noldova/context.core";

import { Resources } from "../resources.ts";

// Takes out of what git, a hook or a server printed whatever could sign someone in or act on a terminal. It runs on whole lines, before any cut: half an address may
// no longer show where its password ends. What a hook or a server prints in a form of its own can't be known, and stays.
export class OutputCleaner {
  public static clean(text: string): string {
    const plain = text.replaceAll(Resources.otherLineEndPattern, Resources.lineEnd).replaceAll(Resources.terminalStringPattern, "").replaceAll(Resources.terminalCodePattern, "")
      .replaceAll(Resources.hiddenCharacterPattern, "");
    const lines = OutputCleaner.withoutHeaders(OutputCleaner.withoutTraces(plain.split(Resources.lineEnd)));
    return OutputCleaner.withoutSecrets(OutputCleaner.cleanAddresses(lines.join(Resources.lineEnd)).replaceAll(Resources.requestTargetPattern, "$1"));
  }

  // For one line that isn't git's output, such as a command as it ran.
  public static cleanLine(text: string): string {
    return OutputCleaner.withoutSecrets(OutputCleaner.cleanAddresses(text));
  }

  // An address keeps its scheme, host and path.
  public static cleanAddresses(text: string): string {
    return text.replaceAll(Resources.addressPattern, t => OutputCleaner.withoutUser(t).replace(Resources.addressQueryPattern, "")).replaceAll(Resources.scpUserinfoPattern, "");
  }

  public static cut(text: string, characters: number): string {
    return text.length <= characters ? text : `${text.slice(0, characters - Resources.outputCut.length).replace(Resources.halfCharacterPattern, "")}${Resources.outputCut}`;
  }

  private static withoutSecrets(text: string): string {
    return text.replaceAll(Resources.credentialFieldPattern, Resources.hiddenValue).replaceAll(Resources.credentialSchemePattern, Resources.hiddenValue)
      .replaceAll(Resources.tokenPattern, Resources.hiddenText);
  }

  // The name and password end at the last @ before the path. A password may hold a raw slash, which looks like a path: then what stands before it isn't a host with a port.
  private static withoutUser(address: string): string {
    const end = address.search(Resources.authorityEndPattern);
    const authority = end < 0 ? address : address.slice(0, end);
    const at = authority.lastIndexOf(Resources.userEnd);
    if (at >= 0)
      return address.slice(at + 1);
    return Resources.hostPattern.test(authority) ? address : address.slice(address.lastIndexOf(Resources.userEnd) + 1);
  }

  // Git's own trace, which GIT_TRACE turns on, holds whole requests. It goes with everything after it, up to the next line that is git's message.
  private static withoutTraces(lines: readonly string[]): readonly string[] {
    const kept: string[] = [];
    let isTrace = false;
    for (const line of lines) {
      if (Resources.tracePattern.test(line)) {
        if (!isTrace)
          kept.push(Resources.traceLeftOut);
        isTrace = true;
      } else if (!isTrace || Resources.gitMessagePattern.test(line)) {
        isTrace = false;
        kept.push(line);
      }
    }
    return kept;
  }

  // A header that signs in goes as a whole line, with the indented lines that go on with it.
  private static withoutHeaders(lines: readonly string[]): readonly string[] {
    const kept: string[] = [];
    let isHeader = false;
    for (const line of lines) {
      if (Resources.secretHeaderPattern.test(line)) {
        kept.push(Resources.hiddenText);
        isHeader = true;
      } else if (!isHeader || !Resources.continuedLinePattern.test(line)) {
        isHeader = false;
        kept.push(line);
      }
    }
    return kept;
  }
}
