import { Component, computed, input, output } from "@angular/core";

import { eventValue } from "../../../core/util/dom-event.util";
import { HlmInput } from "../../../ui/input/input";

/**
 * A note's text box (product spec 7.3, 7.7, 9.2): its label, who reads it, the character count
 * against `assetRules.noteMaxLength` and what is wrong with it. `fieldId` names the textarea; its
 * hint, count and error take it as their prefix (`-hint`, `-count`, `-error`).
 */
@Component({
  selector: "app-note-field",
  imports: [HlmInput],
  template: `
    <div class="flex flex-col gap-1.5">
      <label class="text-base font-medium" [for]="fieldId()">{{ label() }}</label>
      <p [id]="fieldId() + '-hint'" class="text-muted-foreground text-sm">{{ hint() }}</p>
      @if (error()) {
        <p [id]="fieldId() + '-error'" class="text-destructive text-sm font-medium">
          {{ error() }}
        </p>
      }
      <textarea
        hlmInput
        rows="3"
        [id]="fieldId()"
        [attr.maxlength]="max()"
        [attr.aria-describedby]="describedBy()"
        [value]="value()"
        [invalid]="!!error()"
        [errorVisible]="!!error()"
        (input)="valueChange.emit(eventValue($event))"
        data-testid="note-input"
      ></textarea>
      <p [id]="fieldId() + '-count'" class="text-muted-foreground text-sm">
        {{ value().length }} of {{ max() }} characters
      </p>
    </div>
  `,
})
export class NoteFieldComponent {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly hint = input.required<string>();
  readonly max = input.required<number>();
  readonly value = input.required<string>();
  readonly error = input<string | null>(null);
  readonly valueChange = output<string>();

  protected readonly eventValue = eventValue;
  protected readonly describedBy = computed(() => {
    const id = this.fieldId();
    return [`${id}-hint`, ...(this.error() ? [`${id}-error`] : []), `${id}-count`].join(" ");
  });
}
