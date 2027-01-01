/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { Access } from "../enums/access.ts";
import { Program } from "../enums/program.ts";
import { FolderNotAbsoluteException } from "../exceptions/folder-not-absolute.exception.ts";
import { Resources } from "../resources.ts";
import { GitArguments } from "./git-arguments.ts";
import { GitPath } from "./git-path.ts";
import type { ProgramLimits } from "./program-limits.ts";

export class ProgramRun {
  public readonly program: Program;
  public readonly access: Access;
  public readonly arguments: readonly string[];
  public readonly workingFolder: string;
  public readonly gitFolder: string | null;
  public readonly commonGitFolder: string | null;
  public readonly limits: ProgramLimits;
  public readonly signal: AbortSignal | undefined;
  public readonly input: Buffer;
  public readonly isLogged: boolean;
  public readonly onErrors: ((chunk: Buffer) => void) | null;
  public readonly onOutput: ((chunk: Buffer) => void) | null;
  // The file git takes for the repository's index, or null for its own.
  public readonly indexFile: string | null;
  // Settings for this run alone, kept out of its arguments, since an address may hold a password.
  public readonly variables: Readonly<Record<string, string>>;
  // What runs last before the program starts, once the run has its turn, so nothing of the module's own comes between; when it fails, the program doesn't start.
  public readonly before: (() => Promise<void>) | null;

  private constructor(
    program: Program,
    access: Access,
    launchArguments: readonly string[],
    workingFolder: string,
    gitFolder: string | null,
    commonGitFolder: string | null,
    limits: ProgramLimits,
    signal?: AbortSignal,
    input: Buffer = Buffer.alloc(0),
    isLogged: boolean = true,
    onErrors: ((chunk: Buffer) => void) | null = null,
    onOutput: ((chunk: Buffer) => void) | null = null,
    indexFile: string | null = null,
    variables: Readonly<Record<string, string>> = {},
    before: (() => Promise<void>) | null = null) {
    ProgramRun.requireAbsolute(Resources.workingFolderName, workingFolder);
    ProgramRun.requireAbsolute(Resources.gitFolderName, gitFolder);
    ProgramRun.requireAbsolute(Resources.commonGitFolderName, commonGitFolder);
    this.program = program;
    this.access = access;
    this.arguments = launchArguments;
    this.workingFolder = workingFolder;
    this.gitFolder = gitFolder;
    this.commonGitFolder = commonGitFolder;
    this.limits = limits;
    if (!Object.isUndefined(signal))
      this.signal = signal;
    this.input = input;
    this.isLogged = isLogged;
    this.onErrors = onErrors;
    this.onOutput = onOutput;
    this.indexFile = indexFile;
    this.variables = variables;
    this.before = before;
  }

  public static readGit(gitArguments: GitArguments, workingFolder: string, limits: ProgramLimits, signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Git, Access.Read, gitArguments.values, workingFolder, null, null, limits, signal);
  }

  // A read that may load what a partial clone left out from the repository's remote, for the person's own click.
  public static loadGit(gitArguments: GitArguments, workingFolder: string, limits: ProgramLimits, signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Git, Access.Load, gitArguments.values, workingFolder, null, null, limits, signal);
  }

  public withInput(input: Buffer): ProgramRun {
    return this.with({ input });
  }

  public withIndex(indexFile: string | null): ProgramRun {
    return this.with({ indexFile });
  }

  public watchingOutput(onOutput: (chunk: Buffer) => void): ProgramRun {
    return this.with({ onOutput });
  }

  public unlogged(): ProgramRun {
    return this.with({ isLogged: false });
  }

  public withVariables(variables: Readonly<Record<string, string>>): ProgramRun {
    return this.with({ variables });
  }

  public after(before: () => Promise<void>): ProgramRun {
    return this.with({ before });
  }

  public static newGit(gitArguments: GitArguments, workingFolder: string, limits: ProgramLimits, onErrors: ((chunk: Buffer) => void) | null, signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Git, Access.Write, gitArguments.values, workingFolder, null, null, limits, signal, Buffer.alloc(0), false, onErrors);
  }

  public static writeGit(
    gitArguments: GitArguments,
    workingFolder: string,
    gitFolder: string,
    commonGitFolder: string,
    limits: ProgramLimits,
    signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Git, Access.Write, gitArguments.withLiteralPaths().values, workingFolder, gitFolder, commonGitFolder, limits, signal);
  }

  // A run the module starts by itself that still writes in the git folder: it waits its turn as a write does, with a read's settings and environment.
  public static ownGit(
    gitArguments: GitArguments,
    workingFolder: string,
    gitFolder: string,
    commonGitFolder: string,
    limits: ProgramLimits,
    signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Git, Access.Read, gitArguments.values, workingFolder, gitFolder, commonGitFolder, limits, signal);
  }

  public static writeGitPaths(
    gitArguments: GitArguments,
    paths: readonly (string | GitPath)[],
    workingFolder: string,
    gitFolder: string,
    commonGitFolder: string,
    limits: ProgramLimits,
    signal?: AbortSignal): ProgramRun {
    const literal = Buffer.from(Resources.literalPathMagic);
    const end = Buffer.from(Resources.nulCharacter);
    const input = Buffer.concat(paths.flatMap(t => [literal, Object.isString(t) ? Buffer.from(t) : GitPath.toBytes(t.text, t.bytes), end]));

    return ProgramRun.writeGit(new GitArguments([...gitArguments.options, ...Resources.pathsFromInputArguments]), workingFolder, gitFolder, commonGitFolder,
      limits.forPaths(paths.length), signal).withInput(input);
  }

  public static runGh(access: Access, ghArguments: readonly string[], workingFolder: string, limits: ProgramLimits, signal?: AbortSignal): ProgramRun {
    return new ProgramRun(Program.Gh, access, ghArguments, workingFolder, null, null, limits, signal);
  }

  private with(changes: Partial<Pick<ProgramRun, "input" | "isLogged" | "onOutput" | "indexFile" | "variables" | "before">>): ProgramRun {
    const { input, isLogged, onOutput, indexFile, variables, before } = {
      input: this.input, isLogged: this.isLogged, onOutput: this.onOutput, indexFile: this.indexFile, variables: this.variables, before: this.before, ...changes
    };
    return new ProgramRun(this.program, this.access, this.arguments, this.workingFolder, this.gitFolder, this.commonGitFolder, this.limits, this.signal, input,
      isLogged, this.onErrors, onOutput, indexFile, variables, before);
  }

  private static requireAbsolute(name: string, folder: string | null): void {
    if (!Object.isNull(folder) && !path.isAbsolute(folder))
      throw new FolderNotAbsoluteException(name, folder);
  }
}
