import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideFlag } from "@ng-icons/lucide";

import { HlmButton } from "../../../ui/button/button";
import { CHIP, CHIP_INPUT } from "../chip-classes";
import { FaultActionsService, type NoteActionAnswer } from "../data/fault-actions.service";
import type { NoteFlagReason, TimelineEntry } from "../data/fault.queries";
import { focusIsLost } from "../data/fault-sheet.service";
import { FAULT_TEXT, FLAG_REASONS } from "../data/status-labels.util";
import { noteClaimText } from "../data/timeline.util";
import type { ModerationAnswer } from "../moderation/moderation.service";
import { ModeratorNoteComponent } from "../moderation/moderator-note.component";

let nextId = 0;

/**
 * One note under its phase (product spec 7.7, 7.10, 8.4, 9.2, 9.4): who claimed what and how long ago,
 * then the text, or "Note hidden" / "Note removed" in its place. The text is another rider's: shown
 * as plain text only, its line breaks folded, long words wrapped, nothing linked.
 *
 * Signed in, another rider's shown note has **Flag** (reasons, then send) and the viewer's own has
 * **Remove my note** (asked first), both also while reporting is paused. Answers show on the note's
 * own status line; what was done shows at once, for an older issue's note is not read again.
 * shortcut: a flag that hides an older issue's note shows on it only after a reload.
 *
 * A moderator also gets **Hide note** / **Keep note** and what riders cannot see
 * (`ModeratorNoteComponent`, loaded lazily).
 * shortcut: an older issue's note is not read again after a moderator's decision either.
 *
 * The timeline drops its notes while the board is another account's, so none of this outlives it.
 */
@Component({
  selector: "app-timeline-note",
  imports: [NgIcon, HlmButton, ModeratorNoteComponent],
  providers: [provideIcons({ lucideFlag })],
  template: `
    <div
      class="border-border flex flex-col gap-1 border-l-2 pl-3 @max-3xs:border-l-0 @max-3xs:pl-0"
      data-testid="timeline-note"
    >
      <p class="text-muted-foreground text-sm" data-testid="note-claim">{{ claim() }}:</p>
      @if (state() === "SHOWN") {
        <p [id]="id + '-text'" class="text-base wrap-anywhere" data-testid="note-text">
          {{ entry().note }}
        </p>
      } @else {
        <p class="text-muted-foreground text-base italic" data-testid="note-text">
          {{ state() === "REMOVED" ? "Note removed" : "Note hidden" }}
        </p>
      }
      @if (flagged() && !answer()) {
        <p class="text-muted-foreground text-sm" data-testid="note-flagged">{{ text.flagged }}</p>
      }

      @switch (panel()) {
        @case ("flag") {
          <form
            class="flex flex-col gap-3 pt-1"
            (submit)="sendFlag($event)"
            data-testid="flag-form"
          >
            <!-- A fieldset is otherwise never narrower than its longest chip. -->
            <fieldset
              class="min-w-0"
              [attr.aria-describedby]="chooseFirst() ? id + '-flag-error' : null"
            >
              <legend class="mb-2 text-base font-medium">{{ text.flagQuestion }}</legend>
              @if (chooseFirst()) {
                <p
                  [id]="id + '-flag-error'"
                  class="text-destructive mb-2 text-sm font-medium"
                  data-testid="flag-error"
                >
                  {{ text.flagChoose }}
                </p>
              }
              <div class="flex flex-wrap gap-3">
                @for (reason of reasons; track reason.code) {
                  <label [class]="chip">
                    <input
                      type="radio"
                      [class]="chipInput"
                      [name]="id + '-reason'"
                      [value]="reason.code"
                      [checked]="chosen() === reason.code"
                      (change)="choose(reason.code)"
                    />
                    {{ reason.label }}
                  </label>
                }
              </div>
            </fieldset>
            <div class="flex flex-wrap gap-3">
              <button
                hlmBtn
                size="xl"
                type="submit"
                class="aria-disabled:opacity-50"
                [attr.aria-disabled]="sending() || null"
                data-testid="send-flag"
              >
                Send flag
              </button>
              <button hlmBtn size="xl" variant="ghost" (click)="close()" data-testid="cancel-flag">
                Cancel
              </button>
            </div>
          </form>
        }
        @case ("remove") {
          <div
            role="group"
            [attr.aria-labelledby]="id + '-remove'"
            class="flex flex-col gap-3 pt-1"
          >
            <p
              #removeQuestion
              [id]="id + '-remove'"
              tabindex="-1"
              class="text-base font-medium outline-none"
              data-testid="remove-question"
            >
              {{ text.removeQuestion }}
            </p>
            <div class="flex flex-wrap gap-3">
              <button
                hlmBtn
                size="xl"
                class="aria-disabled:opacity-50"
                [attr.aria-disabled]="sending() || null"
                (click)="remove()"
                data-testid="confirm-remove"
              >
                Yes, remove it
              </button>
              <button hlmBtn size="xl" variant="outline" (click)="close()" data-testid="keep-note">
                No, keep it
              </button>
            </div>
          </div>
        }
        @default {
          @if (canFlag()) {
            <button
              #flagButton
              hlmBtn
              size="xl"
              variant="ghost"
              class="self-start"
              [attr.aria-label]="'Flag the note: ' + claim()"
              [attr.aria-describedby]="id + '-text'"
              (click)="open('flag')"
              data-testid="flag-note"
            >
              <ng-icon name="lucideFlag" aria-hidden="true" />
              Flag
            </button>
          }
          @if (canRemove()) {
            <button
              #removeButton
              hlmBtn
              size="xl"
              variant="ghost"
              class="self-start"
              [attr.aria-label]="'Remove my note: ' + claim()"
              (click)="open('remove')"
              data-testid="remove-note"
            >
              Remove my note
            </button>
          }
        }
      }
      @if (actions.isModerator() && state() !== "REMOVED") {
        @defer (on immediate) {
          <app-moderator-note
            [entry]="entry()"
            [about]="claim()"
            [shownTextId]="state() === 'SHOWN' ? id + '-text' : null"
            (answered)="moderated($event)"
          />
        }
      }
      <!-- Exists before its text changes, so the answer is read out (spec 9.4). -->
      <p
        #answerLine
        role="status"
        tabindex="-1"
        class="text-base font-medium outline-none"
        [class.sr-only]="!answer()"
        data-testid="note-answer"
      >
        {{ answer() }}
      </p>
    </div>
  `,
})
export class TimelineNoteComponent {
  readonly entry = input.required<TimelineEntry>();
  /** Epoch ms of the minute tick: the claim's age follows it. */
  readonly now = input.required<number>();

  protected readonly actions = inject(FaultActionsService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly text = FAULT_TEXT;
  protected readonly reasons = FLAG_REASONS;
  protected readonly chip = CHIP;
  protected readonly chipInput = CHIP_INPUT;
  protected readonly id = `timeline-note-${nextId++}`;

  private readonly flagButton = viewChild<ElementRef<HTMLElement>>("flagButton");
  private readonly removeButton = viewChild<ElementRef<HTMLElement>>("removeButton");
  private readonly removeQuestion = viewChild<ElementRef<HTMLElement>>("removeQuestion");
  private readonly answerLine = viewChild<ElementRef<HTMLElement>>("answerLine");

  protected readonly panel = signal<"flag" | "remove" | null>(null);
  protected readonly chosen = signal<NoteFlagReason | null>(null);
  protected readonly chooseFirst = signal(false);
  protected readonly sending = signal(false);
  protected readonly answer = signal("");
  private readonly removedHere = signal(false);
  private readonly flaggedHere = signal(false);

  protected readonly claim = computed(() => noteClaimText(this.entry(), this.now()));
  protected readonly state = computed(() =>
    this.removedHere() ? "REMOVED" : this.entry().noteState,
  );
  protected readonly flagged = computed(() => this.flaggedHere() || this.entry().flaggedByMe);
  protected readonly canFlag = computed(
    () =>
      this.actions.isSignedIn() &&
      this.state() === "SHOWN" &&
      !this.entry().isMine &&
      !this.flagged(),
  );
  protected readonly canRemove = computed(
    () =>
      this.actions.isSignedIn() &&
      this.entry().isMine &&
      (this.state() === "SHOWN" || this.state() === "HIDDEN"),
  );

  protected open(panel: "flag" | "remove"): void {
    this.panel.set(panel);
    this.chosen.set(null);
    this.chooseFirst.set(false);
    this.answer.set("");
    this.focusLater(() =>
      panel === "flag" ? this.host.querySelector("input") : this.removeQuestion()?.nativeElement,
    );
  }

  protected close(): void {
    const from = this.panel();
    this.panel.set(null);
    this.answer.set("");
    this.focusLater(
      () => (from === "flag" ? this.flagButton() : this.removeButton())?.nativeElement,
    );
  }

  protected choose(reason: NoteFlagReason): void {
    this.chosen.set(reason);
    this.chooseFirst.set(false);
  }

  protected sendFlag(event: Event): void {
    event.preventDefault();
    if (this.sending()) return;
    const reason = this.chosen();
    if (!reason) {
      this.chooseFirst.set(true);
      this.host.querySelector("input")?.focus();
      return;
    }
    this.settle(this.actions.flagNote(this.entry().id, reason), () => this.flaggedHere.set(true));
  }

  protected remove(): void {
    if (this.sending()) return;
    this.settle(this.actions.removeNote(this.entry().id), () => this.removedHere.set(true));
  }

  /** A moderator hid or kept the note: read again, then say so; a refusal takes the controls. */
  protected async moderated(answer: ModerationAnswer): Promise<void> {
    if (answer.status === "lost") {
      this.actions.refuseModerator(answer.text);
      void this.actions.refresh();
      return;
    }
    if (answer.status !== "failed") await this.actions.refresh();
    if (this.destroyRef.destroyed) return;
    this.answer.set(answer.text);
    this.focusLater(() => (focusIsLost() ? this.answerLine()?.nativeElement : null));
  }

  /** Words the answer; the question stays only when none came, to be sent again. */
  private settle(sent: Promise<NoteActionAnswer | null>, done: () => void): void {
    this.sending.set(true);
    this.answer.set("");
    void sent.then((result) => {
      if (this.destroyRef.destroyed) return;
      this.sending.set(false);
      if (!result) return;
      this.answer.set(result.text);
      if (result.status === "failed") return;
      if (result.status === "done") done();
      this.panel.set(null);
      // The button that had focus went with the question: focus goes to the answer.
      this.focusLater(() => (focusIsLost() ? this.answerLine()?.nativeElement : null));
    });
  }

  private focusLater(target: () => HTMLElement | null | undefined): void {
    afterNextRender(() => target()?.focus(), { injector: this.injector });
  }
}
