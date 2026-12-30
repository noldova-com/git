/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, input, type InputSignal, output, type OutputEmitterRef } from "@angular/core";
import { ButtonComponent, ButtonVariant, DialogComponent } from "@noldova/ui.components.angular";

import { Resources } from "../../../resources.ts";
import type { GitFormatKind } from "../../enums/git-format-kind.ts";

@Component({
  selector: "nol-git-discard-dialog",
  imports: [ButtonComponent, DialogComponent],
  templateUrl: "./git-discard-dialog.component.html",
  styleUrl: "./git-discard-dialog.component.css"
})
export class GitDiscardDialogComponent {
  protected readonly resources: typeof Resources = Resources;
  protected readonly secondary: ButtonVariant = ButtonVariant.Secondary;

  public readonly path: InputSignal<string> = input.required<string>();
  public readonly untracked: InputSignal<boolean> = input.required<boolean>();
  public readonly undoable: InputSignal<boolean> = input.required<boolean>();
  public readonly files: InputSignal<number | null> = input<number | null>(null);
  // Whether the discard takes every change of the working folder, and how many of its files are new, which discarding deletes.
  public readonly everything: InputSignal<boolean> = input<boolean>(false);
  public readonly newFiles: InputSignal<number> = input<number>(0);
  // What the discard puts back when no line's text changed in any of the files, otherwise empty.
  public readonly formats: InputSignal<readonly GitFormatKind[]> = input<readonly GitFormatKind[]>([]);
  public readonly answered: OutputEmitterRef<boolean> = output<boolean>();
}
