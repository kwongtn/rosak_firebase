import { Component, computed, input } from "@angular/core";

import type { TimelineEntry } from "../data/fault.queries";
import { noteClaimText } from "../data/timeline.util";

/**
 * One note under its phase (product spec 7.7, 9.2): who claimed what and how long ago, then the
 * text, or "Note hidden" / "Note removed" in its place. The text is another rider's: shown as plain
 * text only, its line breaks folded, long words wrapped, nothing linked.
 */
@Component({
  selector: "app-timeline-note",
  template: `
    <div class="border-border flex flex-col gap-1 border-l-2 pl-3" data-testid="timeline-note">
      <p class="text-muted-foreground text-sm" data-testid="note-claim">{{ claim() }}:</p>
      @if (entry().noteState === "SHOWN") {
        <p class="text-base [overflow-wrap:anywhere]" data-testid="note-text">{{ entry().note }}</p>
      } @else {
        <p class="text-muted-foreground text-base italic" data-testid="note-text">
          {{ entry().noteState === "REMOVED" ? "Note removed" : "Note hidden" }}
        </p>
      }
    </div>
  `,
})
export class TimelineNoteComponent {
  readonly entry = input.required<TimelineEntry>();
  /** Epoch ms of the minute tick: the claim's age follows it. */
  readonly now = input.required<number>();

  protected readonly claim = computed(() => noteClaimText(this.entry(), this.now()));
}
