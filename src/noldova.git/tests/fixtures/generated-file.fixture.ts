/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ChangedLines } from "./changed-lines.fixture.ts";

interface IFilePart {
  readonly original: string;
  readonly modified: string;
}

// A file made of parts whose two sides are known, so the bytes the index must hold once one change is staged alone are known without any diff.
export class GeneratedFile {
  public static readonly shapes: readonly string[] = ["adds", "mixes", "removes"];
  private static readonly BREAK: RegExp = /\r\n|\r|\n/gv;

  public readonly name: string;
  private readonly mark: string;
  private readonly breaks: readonly string[];
  private readonly endsWithBreak: boolean;
  private readonly parts: readonly IFilePart[];
  private written: number = 0;

  public constructor(shape: string, mark: string, breaks: readonly string[], endsWithBreak: boolean) {
    this.name = `${shape}.txt`;
    this.mark = mark;
    this.breaks = breaks;
    this.endsWithBreak = endsWithBreak;
    this.parts = this.partsOf(shape);
  }

  public get original(): string {
    return this.mark + this.parts.map(t => t.original).join("");
  }

  public get modified(): string {
    return this.mark + this.parts.map(t => t.modified).join("");
  }

  public get changes(): readonly number[] {
    return this.parts.flatMap((t, index) => t.original === t.modified ? [] : [index]);
  }

  public withOnly(change: number): string {
    return this.mark + this.parts.map((t, index) => index === change ? t.modified : t.original).join("");
  }

  // The change's lines in the original text and in the modified one, whose parts before the change are all modified, or all original.
  public linesOf(change: number, isAlone: boolean): ChangedLines {
    const before = this.parts.slice(0, change);
    const originalStart = GeneratedFile.lineAfter(before.map(t => t.original).join(""));
    const modifiedStart = isAlone ? originalStart : GeneratedFile.lineAfter(before.map(t => t.modified).join(""));
    const { original, modified } = this.parts[change] ?? { original: "", modified: "" };
    return new ChangedLines(originalStart, originalStart + GeneratedFile.lineCount(original), modifiedStart, modifiedStart + GeneratedFile.lineCount(modified));
  }

  private partsOf(shape: string): readonly IFilePart[] {
    switch (shape) {
      case "adds":
        return [this.part([], ["new"]), this.same("a"), this.part(["b"], ["x", "y"]), ...this.endOf("", "last")];
      case "removes":
        return [this.part(["old"], []), this.same("a"), this.part(["b", "c"], []), this.same("d"), this.part([], ["m"]), ...this.endOf("last", "")];
      default:
        return [this.part(["\u00e9"], ["\u00fc"]), this.part(["a"], ["  a"]), this.part(["b"], ["x"]),
          this.part(["c"], ["  c"]), ...this.endOf("last", "other")];
    }
  }

  // The line before the last one, and the last one. With no break at the file's end, a last line that comes or goes brings or takes the break before it.
  private endOf(original: string, modified: string): readonly IFilePart[] {
    if (this.endsWithBreak)
      return [this.same("z"), this.part(original === "" ? [] : [original], modified === "" ? [] : [modified])];
    if (original !== "" && modified !== "")
      return [this.same("z"), { original, modified }];
    const lineBreak = this.nextBreak();
    return [{ original: "z", modified: "z" }, { original: original && lineBreak + original, modified: modified && lineBreak + modified }];
  }

  private part(original: readonly string[], modified: readonly string[]): IFilePart {
    return { original: original.map(t => t + this.nextBreak()).join(""), modified: modified.map(t => t + this.nextBreak()).join("") };
  }

  private same(line: string): IFilePart {
    const text = line + this.nextBreak();
    return { original: text, modified: text };
  }

  private nextBreak(): string {
    return this.breaks[this.written++ % this.breaks.length] ?? "";
  }

  private static lineAfter(text: string): number {
    return GeneratedFile.breakCount(text) + Number(text !== "" && !text.endsWith("\n"));
  }

  private static lineCount(text: string): number {
    return GeneratedFile.breakCount(text) + Number(text !== "" && !/^[\r\n]|\n$/v.test(text));
  }

  private static breakCount(text: string): number {
    return [...text.matchAll(GeneratedFile.BREAK)].length;
  }
}
