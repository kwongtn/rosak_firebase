import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from "@angular/core";

import { HlmButton } from "../../../ui/button/button";
import { FaultActionsService } from "../data/fault-actions.service";
import type { FaultEntry, UnitStatus } from "../data/fault.queries";
import { draftKey } from "../data/note-drafts";
import { FAULT_TEXT, isBlankNote, openIssue, spokenUnit } from "../data/status-labels.util";
import { NoteFieldComponent } from "./note-field.component";

let nextId = 0;

/**
 * **Add a note** to the viewer's own claim, wherever the server says one can be added
 * (`viewerCanAddNote`): right after a vote, on the row it was made on, and on the sheet's Sent
 * step. A note a report did not save is offered here too, with its text. Answers show on the
 * unit's status line. Nothing shows while notes are closed.
 */
@Component({
  selector: "app-add-note",
  imports: [HlmButton, NoteFieldComponent],
  // The row and the sheet space their own children: this adds no box of its own.
  host: { class: "contents" },
  template: `
    @if (actions.notesOpen()) {
      @if (target(); as target) {
        @if (formOpen()) {
          <div class="flex max-w-lg flex-col gap-2" data-testid="add-note-form">
            @if (unsaved()) {
              <p class="text-base font-medium">Your note was not saved.</p>
            }
            <app-note-field
              [fieldId]="fieldId"
              label="Your note"
              [hint]="team() ? text.noteTeamHint : text.noteHint"
              [max]="actions.noteMax()"
              [value]="draft()"
              [error]="error()"
              (valueChange)="onType($event)"
            />
            <div class="flex flex-wrap gap-3">
              <button
                hlmBtn
                size="xl"
                class="aria-disabled:opacity-50"
                [attr.aria-disabled]="busy() || null"
                [attr.aria-label]="'Send note, ' + spoken()"
                (click)="send(target.id)"
                data-testid="send-note"
              >
                Send note
              </button>
              <button
                hlmBtn
                size="xl"
                variant="ghost"
                [attr.aria-label]="(unsaved() ? 'Discard note, ' : 'Cancel the note, ') + spoken()"
                (click)="cancel()"
                data-testid="cancel-note"
              >
                {{ unsaved() ? "Discard note" : "Cancel" }}
              </button>
            </div>
          </div>
        } @else {
          <button
            #addButton
            hlmBtn
            size="xl"
            variant="ghost"
            class="self-start"
            [attr.aria-label]="'Add a note, ' + spoken()"
            (click)="openForm()"
            data-testid="add-note"
          >
            Add a note
          </button>
        }
      } @else if (leftover(); as leftover) {
        <div class="flex max-w-lg flex-col gap-2" data-testid="note-unsaved">
          <p class="text-base font-medium">Your note has not been sent.</p>
          <p class="text-base [overflow-wrap:anywhere] whitespace-pre-line">{{ leftover.text }}</p>
          <button
            hlmBtn
            size="xl"
            variant="outline"
            class="self-start"
            [attr.aria-label]="'Discard note, ' + spoken()"
            (click)="actions.drafts.clear(leftover.key)"
            data-testid="discard-note"
          >
            Discard note
          </button>
        </div>
      }
    }
  `,
})
export class AddNoteComponent {
  readonly unit = input.required<UnitStatus>();
  /** A send was answered (or not): the host places focus. */
  readonly done = output<void>();

  protected readonly actions = inject(FaultActionsService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly text = FAULT_TEXT;
  protected readonly fieldId = `add-note-${nextId++}`;

  private readonly addButton = viewChild<ElementRef<HTMLElement>>("addButton");
  /** Opened by this viewer; another account starts closed. */
  private readonly opened = linkedSignal({
    source: () => this.actions.viewerKey(),
    computation: () => false,
  });
  private readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The viewer's claim a note can go to now: on the open issue first, else their latest one. */
  protected readonly target = computed((): FaultEntry | null => {
    const unit = this.unit();
    const claims = [openIssue(unit)?.myLastEntry, unit.myLastEntry];
    return claims.find((claim) => claim?.viewerCanAddNote) ?? null;
  });
  /** A team mark's "works", which moderators alone read: not the claim that closed an issue. */
  protected readonly team = computed(() => {
    const unit = this.unit();
    return (
      !openIssue(unit) &&
      unit.code === "TEAM_MAINTENANCE" &&
      this.target()?.id !== unit.lastClosed?.myLastEntry?.id
    );
  });
  private readonly key = computed(() =>
    draftKey(this.team() ? "add-team" : "add", this.unit().asset.id),
  );
  protected readonly draft = computed(() => this.actions.drafts.text(this.key()));
  protected readonly unsaved = computed(() => this.actions.drafts.isUnsaved(this.key()));
  protected readonly formOpen = computed(() => this.opened() || this.unsaved());
  /** A note not taken, with no claim left to add it to: shown, so it can be copied or dropped. */
  protected readonly leftover = computed(() => {
    for (const box of ["add", "add-team"] as const) {
      const key = draftKey(box, this.unit().asset.id);
      if (this.actions.drafts.isUnsaved(key)) return { key, text: this.actions.drafts.text(key) };
    }
    return null;
  });
  protected readonly spoken = computed(() => spokenUnit(this.unit().asset));
  protected readonly busy = computed(() => {
    const state = this.actions.rowState(this.unit().asset.id)?.kind;
    return this.sending() || state === "sending" || !this.actions.authKnown();
  });

  protected openForm(): void {
    this.opened.set(true);
    this.error.set(null);
    afterNextRender(() => this.focusField(), { injector: this.injector });
  }

  protected onType(value: string): void {
    this.error.set(null);
    this.actions.drafts.type(this.key(), value);
  }

  protected cancel(): void {
    this.actions.drafts.clear(this.key());
    this.opened.set(false);
    this.error.set(null);
    afterNextRender(() => this.addButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected send(entryId: string): void {
    if (this.busy()) return;
    const note = this.draft();
    if (isBlankNote(note)) {
      this.error.set(FAULT_TEXT.noteEmpty);
      this.focusField();
      return;
    }
    this.sending.set(true);
    void this.actions.addNote(this.unit().asset.id, entryId, note, this.team()).then((saved) => {
      if (this.destroyRef.destroyed) return;
      this.sending.set(false);
      if (saved) this.opened.set(false);
      this.done.emit();
    });
  }

  private focusField(): void {
    this.host.querySelector("textarea")?.focus();
  }
}
