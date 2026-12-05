import { Component, computed, inject, input, output } from "@angular/core";

import { HlmButton } from "../../../ui/button/button";
import { FaultActionsService } from "../data/fault-actions.service";
import type { PendingSend } from "../data/pending-send.util";
import { FAULT_TEXT, keptSendText } from "../data/status-labels.util";

/**
 * A kept send whose unit has since been merged or hidden (spec 9.3): no row would show it, and it
 * can only be discarded.
 */
@Component({
  selector: "app-gone-send",
  imports: [HlmButton],
  template: `
    <div class="flex flex-col gap-2 rounded-lg border p-3" data-testid="gone-send">
      <p class="text-base">Not sent: {{ what() }}. {{ text.unitGone }}</p>
      <button
        hlmBtn
        size="xl"
        variant="outline"
        class="self-start"
        [attr.aria-label]="'Discard: ' + what()"
        (click)="discard()"
        data-testid="gone-send-discard"
      >
        Discard
      </button>
    </div>
  `,
})
export class GoneSendComponent {
  readonly pending = input.required<PendingSend>();
  /** Discarded; this block goes with it, so the host moves focus. */
  readonly discarded = output<void>();

  private readonly actions = inject(FaultActionsService);
  protected readonly text = FAULT_TEXT;
  protected readonly what = computed(() => keptSendText(this.pending()));

  protected discard(): void {
    this.actions.discard(this.pending());
    this.discarded.emit();
  }
}
