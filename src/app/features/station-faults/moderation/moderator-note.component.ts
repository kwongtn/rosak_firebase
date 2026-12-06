import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from "@angular/core";

import { HlmButton } from "../../../ui/button/button";
import type { ModeratedEntry } from "./moderation.queries";
import { ModerationService, type ModerationAnswer } from "./moderation.service";
import { MOD_TEXT, flagsText } from "./moderation.util";

let nextId = 0;

/**
 * A moderator's view of one note (spec 7.10, 8.4): the text riders cannot see, the flag counts, and
 * **Hide note** / **Keep note**; for a team claim, **Mark seen** and **Hide note**. A withdrawn
 * note (To review only) has no text here and no Keep, which would also lift its writer's hold
 * unseen. Nothing about the note shows while notes are switched off. The host says the answer.
 */
@Component({
  selector: "app-moderator-note",
  imports: [HlmButton],
  template: `
    <div class="flex flex-col gap-2" data-testid="mod-note">
      @if (withdrawn()) {
        <p class="text-base" data-testid="mod-withdrawn">{{ text.withdrawn }}</p>
      } @else if (hiddenText(); as shown) {
        <p
          [id]="textId"
          class="border-border border-l-2 pl-3 text-base wrap-anywhere"
          data-testid="mod-hidden-text"
        >
          <span class="text-muted-foreground block text-sm">{{ shown.label }}</span>
          {{ shown.note }}
        </p>
      }
      @if (flags(); as line) {
        <p class="text-muted-foreground text-sm" data-testid="mod-flags">{{ line }}</p>
      }
      @if (!decided() && (canMarkSeen() || canHide() || canKeep())) {
        <div class="flex flex-wrap gap-3">
          @if (canMarkSeen()) {
            <button
              hlmBtn
              size="xl"
              variant="outline"
              class="aria-disabled:opacity-50"
              [attr.aria-disabled]="busy() || null"
              [attr.aria-label]="'Mark seen: ' + about()"
              [attr.aria-describedby]="describedBy()"
              (click)="decide()"
              data-testid="mod-mark-seen"
            >
              Mark seen
            </button>
          }
          @if (canHide()) {
            <button
              hlmBtn
              size="xl"
              variant="outline"
              class="aria-disabled:opacity-50"
              [attr.aria-disabled]="busy() || null"
              [attr.aria-label]="'Hide note: ' + about()"
              [attr.aria-describedby]="describedBy()"
              (click)="decide(true)"
              data-testid="mod-hide-note"
            >
              Hide note
            </button>
          }
          @if (canKeep()) {
            <button
              hlmBtn
              size="xl"
              variant="outline"
              class="aria-disabled:opacity-50"
              [attr.aria-disabled]="busy() || null"
              [attr.aria-label]="'Keep note: ' + about()"
              [attr.aria-describedby]="describedBy()"
              (click)="decide(false)"
              data-testid="mod-keep-note"
            >
              Keep note
            </button>
          }
        </div>
      }
    </div>
  `,
})
export class ModeratorNoteComponent {
  readonly entry = input.required<ModeratedEntry>();
  /** What the buttons act on, for their names: "A rider says it's broken, 2 h ago". */
  readonly about = input.required<string>();
  readonly teamClaim = input(false);
  /** Under To review the note is not on screen already, and may have been withdrawn. */
  readonly inQueue = input(false);
  readonly notesShown = input(true);
  /** The host's element with the note's text, when it is on screen already. */
  readonly shownTextId = input<string | null>(null);
  readonly answered = output<ModerationAnswer>();

  private readonly moderation = inject(ModerationService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly text = MOD_TEXT;
  protected readonly textId = `moderator-note-${nextId++}`;
  protected readonly busy = signal(false);
  /** Decided here: the buttons go until the entry is read again. */
  protected readonly decided = linkedSignal({ source: this.entry, computation: () => false });

  private readonly removed = computed(() => this.entry().noteState === "REMOVED");
  private readonly flagged = computed(() => !!this.entry().flags?.length);
  protected readonly withdrawn = computed(
    () => this.notesShown() && this.inQueue() && !this.teamClaim() && this.removed(),
  );
  protected readonly hiddenText = computed(() => {
    const { note, noteState } = this.entry();
    if (!this.notesShown() || !note || this.removed()) return null;
    if (this.teamClaim()) return { label: "Only moderators see this note:", note };
    if (noteState === "HIDDEN") return { label: "Riders cannot see this note:", note };
    // On the unit page riders' text is already above.
    return this.inQueue() ? { label: "Riders can see this note:", note } : null;
  });
  protected readonly flags = computed(() =>
    this.notesShown() ? flagsText(this.entry().flags) : null,
  );
  /** The note's words, read with each button: two notes can share a claim and an age. */
  protected readonly describedBy = computed(() =>
    this.hiddenText() ? this.textId : this.shownTextId(),
  );
  protected readonly canMarkSeen = computed(() => this.teamClaim());
  protected readonly canHide = computed(() => {
    if (!this.notesShown()) return false;
    const { note, noteState } = this.entry();
    if (this.teamClaim()) return !!note && !this.removed();
    return noteState === "SHOWN" || (noteState === "HIDDEN" && this.flagged()) || this.withdrawn();
  });
  protected readonly canKeep = computed(() => {
    const { noteState } = this.entry();
    if (!this.notesShown() || this.teamClaim()) return false;
    return noteState === "HIDDEN" || (noteState === "SHOWN" && this.flagged());
  });

  /** `hideNote` left out marks a team claim seen. */
  protected async decide(hideNote?: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    let done = "Marked seen.";
    if (hideNote === false) done = "Note kept.";
    if (hideNote) {
      done = this.teamClaim() ? "Note hidden and claim marked seen." : "Note hidden from riders.";
    }
    const answer = await this.moderation.entry(
      { entryId: this.entry().id, ...(hideNote === undefined ? {} : { hideNote }) },
      done,
    );
    if (this.destroyRef.destroyed) return;
    this.busy.set(false);
    if (!answer) return;
    if (answer.status !== "failed") this.decided.set(true);
    this.answered.emit(answer);
  }
}
