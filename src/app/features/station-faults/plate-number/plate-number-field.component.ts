import { Component, computed, input, model } from "@angular/core";

import { HlmInput } from "../../../ui/input/input";

/**
 * "Is there a number on a plate or sticker?" (spec 6.3, 9.2): an optional box under **More
 * details**, on the add-unit form and on a listed unit's "broken" report while the unit has no
 * published number. What the rider types goes out as `labelSeen`, which only moderators see.
 *
 * `fieldId` names the input; its hint, note and error take it as their prefix (`-hint`, `-note`,
 * `-error`), so a form can find the error and focus the box.
 */
@Component({
  selector: "app-plate-number-field",
  imports: [HlmInput],
  template: `
    <div class="flex flex-col gap-1.5">
      <label class="text-base font-medium" [for]="fieldId()">
        Is there a number on a plate or sticker? Copy it exactly
      </label>
      <p [id]="fieldId() + '-hint'" class="text-muted-foreground text-sm">
        It may be marked PMA. Look on or near the unit. Never get into a lift that is not working to
        look for it.
      </p>
      <p [id]="fieldId() + '-note'" class="text-muted-foreground text-sm">
        Only moderators see this.
      </p>
      @if (error()) {
        <p [id]="fieldId() + '-error'" class="text-destructive text-sm font-medium">
          {{ error() }}
        </p>
      }
      <input
        hlmInput
        class="h-11"
        [id]="fieldId()"
        autocomplete="off"
        autocapitalize="characters"
        [attr.aria-describedby]="describedBy()"
        [value]="value()"
        [invalid]="!!error()"
        [errorVisible]="!!error()"
        (input)="onInput($event)"
        data-testid="plate-number"
      />
    </div>
  `,
})
export class PlateNumberFieldComponent {
  readonly fieldId = input.required<string>();
  readonly value = model.required<string>();
  readonly error = input<string | null | undefined>(null);

  protected readonly describedBy = computed(() => {
    const id = this.fieldId();
    return [`${id}-hint`, `${id}-note`, ...(this.error() ? [`${id}-error`] : [])].join(" ");
  });

  protected onInput(event: Event): void {
    this.value.set((event.target as HTMLInputElement).value);
  }
}
