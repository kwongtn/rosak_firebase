import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideCheck, lucideChevronRight, lucideUndo2 } from "@ng-icons/lucide";

import { klInstant } from "../../../core/time/kl-date";
import { HlmButton } from "../../../ui/button/button";
import { FaultActionsService } from "../data/fault-actions.service";
import type { AssetReportResult, UnitStatus } from "../data/fault.queries";
import { draftKey } from "../data/note-drafts";
import type { PendingSend } from "../data/pending-send.util";
import {
  FAULT_TEXT,
  MODERATOR_VOTE_TEXT,
  classWord,
  evidenceText,
  expectedBackLine,
  isBlankNote,
  keptSendText,
  openIssue,
  spokenUnit,
  stillBrokenDue,
  tallyLine,
  uncheckedLine,
  unitName,
  updatedLine,
  voteName,
  type VoteSide,
  voteText,
  worksNeededLine,
  worksNotCounted,
  worksQuestion,
  yourVoteLine,
} from "../data/status-labels.util";
import { AddNoteComponent } from "../note/add-note.component";
import { NoteFieldComponent } from "../note/note-field.component";
import { UnitStateComponent } from "../unit-state/unit-state.component";

/** The 44px buttons; `aria-disabled` keeps a button focusable while it would do nothing. A selected
 *  side stays at full strength while disabled: it says "your vote", so it must stay readable.
 *  Never narrower than its longest word, so the row wraps them under each other at 200% text. */
const ACTION =
  "min-w-min flex-1 whitespace-normal aria-disabled:cursor-not-allowed [&[aria-disabled=true]:not([aria-pressed=true])]:opacity-50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground";

/** An inline question that replaces the buttons until it is answered. */
type Question =
  // As it was asked. `seen`: the issue's `lastBrokenAt`, which a moderator's answer is about.
  // `noted`: with the note box of a team mark's claim.
  | { kind: "works"; retry: PendingSend | null; seen?: string; noted?: boolean }
  | { kind: "problem" }
  | { kind: "still-broken"; pending: PendingSend };

let nextId = 0;

/**
 * One lift or escalator: its name, its state in words, icon and colour (spec 9.1), and the buttons
 * of spec 9.2. On an open issue: **Still broken** and **It works now**, each with the server's
 * tally, the viewer's side selected and the lines that explain it. The tallies change only when the
 * server answers. **It works now** asks its question first ("Yes" sits away from the thumb), and an
 * escalator's **Still broken** asks which problem. **Report broken** goes to the report sheet.
 * While notes are on, a team mark's "works" question takes one for moderators, and a vote can be
 * followed by **Add a note**. On the unit's page a moderator reads the two buttons as **Confirm
 * broken** and **Fixed, checked**, with the tally as a line of its own (spec 7.10).
 */
@Component({
  selector: "app-unit-row",
  imports: [
    NgIcon,
    RouterLink,
    HlmButton,
    AddNoteComponent,
    NoteFieldComponent,
    UnitStateComponent,
  ],
  providers: [provideIcons({ lucideCheck, lucideChevronRight, lucideUndo2 })],
  template: `
    <div
      class="flex flex-col gap-2"
      [class]="inSheet() || onPage() ? '' : 'border-border bg-card rounded-lg border p-3'"
      data-testid="unit-row"
      [attr.data-unit]="unit().asset.id"
    >
      @if (!onPage()) {
        <p
          #nameLine
          tabindex="-1"
          class="text-base font-semibold outline-none"
          [id]="ids.name"
          data-testid="unit-name"
        >
          @if (showClass() && kindWord()) {
            <span class="text-muted-foreground font-normal">{{ kindWord() }} · </span>
          }
          {{ name() }}
        </p>
      }
      @if (showHint() && unit().asset.longDescription) {
        <p class="text-muted-foreground text-sm" data-testid="unit-hint">
          {{ unit().asset.longDescription }}
        </p>
      }
      <app-unit-state [unit]="unit()" />
      <!-- The unit page's headline and counts. -->
      <ng-content />
      @for (line of infoLines(); track $index) {
        <p class="text-muted-foreground text-sm" data-testid="unit-info">{{ line }}</p>
      }

      @if (actions.reportingOpen()) {
        @switch (question()?.kind) {
          @case ("works") {
            <div role="group" [attr.aria-labelledby]="ids.question" class="flex flex-col gap-2">
              <p
                #questionText
                [id]="ids.question"
                tabindex="-1"
                class="text-base font-medium outline-none"
                data-testid="works-question"
              >
                {{ worksQuestionText() }}
              </p>
              @if (teamNote()) {
                <app-note-field
                  class="max-w-lg"
                  [fieldId]="ids.note"
                  [label]="text.noteLabel"
                  [hint]="text.noteTeamHint"
                  [max]="actions.noteMax()"
                  [value]="actions.drafts.text(teamKey())"
                  (valueChange)="actions.drafts.type(teamKey(), $event)"
                />
              }
              <!-- basis-28: the answers stack no later than the vote buttons, whose words are longer. -->
              <div
                class="flex max-w-lg gap-3"
                [class]="yesNo()[0] ? 'flex-wrap-reverse' : 'flex-wrap'"
              >
                @for (yes of yesNo(); track yes) {
                  @if (yes) {
                    <button
                      hlmBtn
                      size="xl"
                      class="basis-28"
                      [class]="action"
                      (click)="confirmWorks()"
                      data-testid="works-yes"
                    >
                      Yes, it works
                    </button>
                  } @else {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="basis-28"
                      [class]="action"
                      (click)="cancelWorks()"
                      data-testid="works-no"
                    >
                      No, go back
                    </button>
                  }
                }
              </div>
              @if (teamNote() && actions.noteHeld(unit().asset.id)) {
                <button
                  hlmBtn
                  size="xl"
                  variant="outline"
                  class="self-start"
                  (click)="confirmWorks(false)"
                  data-testid="works-without-note"
                >
                  Send without the note
                </button>
              }
            </div>
          }
          @case ("problem") {
            <div role="group" [attr.aria-labelledby]="ids.question" class="flex flex-col gap-2">
              <p
                #questionText
                [id]="ids.question"
                tabindex="-1"
                class="text-base font-medium outline-none"
                data-testid="problem-question"
              >
                What is wrong with it now?
              </p>
              <div class="flex max-w-lg flex-wrap gap-3">
                @for (problem of problems(); track problem.code) {
                  <button
                    hlmBtn
                    size="xl"
                    variant="outline"
                    [class]="action"
                    (click)="sendBroken(problem.code)"
                    data-testid="problem-choice"
                  >
                    {{ problem.label }}
                  </button>
                }
                <button
                  hlmBtn
                  size="xl"
                  variant="ghost"
                  [class]="action"
                  (click)="closeQuestion('broken')"
                  data-testid="problem-back"
                >
                  Go back
                </button>
              </div>
            </div>
          }
          @case ("still-broken") {
            <div role="group" [attr.aria-labelledby]="ids.question" class="flex flex-col gap-2">
              <p
                #questionText
                [id]="ids.question"
                tabindex="-1"
                class="text-base font-medium outline-none"
                data-testid="still-broken-question"
              >
                {{ text.stillBrokenQuestion }}
              </p>
              <div class="flex max-w-lg flex-wrap gap-3">
                <button
                  hlmBtn
                  size="xl"
                  [class]="action"
                  (click)="confirmStillBroken()"
                  data-testid="still-broken-yes"
                >
                  Yes, send it
                </button>
                <button
                  hlmBtn
                  size="xl"
                  variant="outline"
                  [class]="action"
                  (click)="discardAsked()"
                  data-testid="still-broken-no"
                >
                  No, discard it
                </button>
              </div>
            </div>
          }
          @default {
            @if (issue(); as issue) {
              @if (askStillBroken()) {
                <p class="text-base font-medium" data-testid="still-broken-nudge">Still broken?</p>
              }
              <div class="flex max-w-lg flex-wrap gap-3" data-testid="vote-buttons">
                <button
                  #brokenButton
                  hlmBtn
                  size="xl"
                  variant="outline"
                  [class]="action"
                  [attr.aria-pressed]="issue.mySide === 'BROKEN'"
                  [attr.aria-disabled]="!canSayBroken() || null"
                  [attr.aria-label]="brokenName()"
                  [attr.aria-describedby]="brokenDescribedBy()"
                  (click)="onStillBroken()"
                  data-testid="vote-broken"
                >
                  @if (issue.mySide === "BROKEN") {
                    <ng-icon name="lucideCheck" class="size-4" aria-hidden="true" />
                  }
                  {{ brokenText() }}
                </button>
                <button
                  #worksButton
                  hlmBtn
                  size="xl"
                  variant="outline"
                  [class]="action"
                  [attr.aria-pressed]="issue.mySide === 'WORKS'"
                  [attr.aria-disabled]="!canSayWorks() || null"
                  [attr.aria-label]="worksName()"
                  [attr.aria-describedby]="worksDescribedBy()"
                  (click)="onWorks()"
                  data-testid="vote-works"
                >
                  @if (issue.mySide === "WORKS") {
                    <ng-icon name="lucideCheck" class="size-4" aria-hidden="true" />
                  }
                  {{ worksText() }}
                </button>
              </div>
            } @else {
              <div class="flex flex-wrap gap-3">
                @if (!inSheet()) {
                  <button
                    #brokenButton
                    hlmBtn
                    size="xl"
                    [class]="action + ' max-w-60'"
                    [attr.aria-disabled]="!canSayBroken() || null"
                    [attr.aria-label]="'Report broken, ' + spoken()"
                    [attr.aria-describedby]="brokenDescribedBy()"
                    (click)="onReportBroken()"
                    data-testid="report-broken"
                  >
                    Report broken
                  </button>
                }
                @if (unit().code === "TEAM_MAINTENANCE") {
                  <button
                    #worksButton
                    hlmBtn
                    size="xl"
                    variant="outline"
                    [class]="action + ' max-w-60'"
                    [attr.aria-disabled]="!canSayWorks() || null"
                    [attr.aria-label]="worksName()"
                    [attr.aria-describedby]="worksDescribedBy()"
                    (click)="onWorks()"
                    data-testid="vote-works"
                  >
                    {{ worksText() }}
                  </button>
                }
              </div>
            }
            <div class="flex flex-col gap-1 text-sm">
              @for (line of voteLines(); track line.id) {
                <p [id]="line.id" class="text-muted-foreground" [attr.data-testid]="line.testId">
                  {{ line.text }}
                </p>
              }
            </div>
            @if (undoEntry(); as entry) {
              <button
                hlmBtn
                size="xl"
                variant="ghost"
                class="self-start aria-disabled:opacity-50"
                [attr.aria-disabled]="busy() || null"
                [attr.aria-label]="undoName(entry.kind)"
                (click)="onUndo(entry.id)"
                data-testid="undo"
              >
                <ng-icon name="lucideUndo2" class="size-4" aria-hidden="true" />
                Undo
              </button>
            }
          }
        }
      }

      <!-- Exists before its text changes, so every result is announced, and stays on screen. -->
      <p
        #statusLine
        role="status"
        tabindex="-1"
        class="text-base outline-none"
        [class.sr-only]="!statusText()"
        [id]="ids.status"
        data-testid="unit-status-line"
      >
        {{ statusText() }}
      </p>
      <!-- Retry and Discard wait while a question about the same send is open. -->
      @switch (question() ? null : rowState()?.kind) {
        @case ("not-sent") {
          <div #answerActions class="flex flex-wrap gap-3">
            <button
              hlmBtn
              size="xl"
              (click)="onRetry()"
              [attr.aria-label]="'Retry: ' + notSentWhat()"
              data-testid="retry"
            >
              Retry
            </button>
            <button
              hlmBtn
              size="xl"
              variant="outline"
              (click)="onDiscard()"
              [attr.aria-label]="'Discard: ' + notSentWhat()"
              data-testid="discard"
            >
              Discard
            </button>
          </div>
        }
        @case ("not-signed-in") {
          <div #answerActions class="flex flex-col gap-2">
            <button
              hlmBtn
              size="xl"
              class="self-start"
              (click)="onTryAgain()"
              data-testid="try-again"
            >
              Try again
            </button>
            <p class="text-base">{{ text.copyLinkHint }}</p>
            <button
              hlmBtn
              size="xl"
              variant="outline"
              class="self-start"
              (click)="actions.copyLink(unit().asset.id)"
              data-testid="copy-link"
            >
              Copy link
            </button>
          </div>
        }
      }
      <!-- After the answer: what a send did not save is read below what it came to. -->
      @if (!question()) {
        <app-add-note [unit]="unit()" (done)="afterNote()" />
      }
      @if (historyLink(); as link) {
        <a
          [routerLink]="link"
          class="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 self-start rounded-md text-base font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3"
          [attr.aria-label]="'History of ' + spoken()"
          data-testid="unit-history"
        >
          History
          <ng-icon name="lucideChevronRight" class="size-4" aria-hidden="true" />
        </a>
      }
    </div>
  `,
})
export class UnitRowComponent {
  readonly unit = input.required<UnitStatus>();
  /** Lead the name with its class ("Lift · …"), as the report sheet's list does. */
  readonly showClass = input(false);
  /** Show the moderator's "how to find it": only where two units would share a name. */
  readonly showHint = input(false);
  /** In the report sheet: no card, and no **Report broken** (the sheet's own form sends it). */
  readonly inSheet = input(false);
  /** On the unit's own page: no card and no name (the page's heading names it), no **History**. */
  readonly onPage = input(false);
  /** **Report broken** was tapped: the host opens (or moves) the report sheet to this unit. */
  readonly reportBroken = output<void>();
  /** The server took a vote from this row (the sheet then shows its Sent step). */
  readonly sent = output<{ kind: "BROKEN" | "WORKS"; result: AssetReportResult }>();

  protected readonly actions = inject(FaultActionsService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly text = FAULT_TEXT;
  protected readonly action = ACTION;

  constructor() {
    // A question left unanswered (the sheet moved on) keeps its text, as "No, go back" does.
    this.destroyRef.onDestroy(() => this.keepLostNote());
  }

  private readonly n = nextId++;
  protected readonly ids = {
    name: `unit-${this.n}-name`,
    question: `unit-${this.n}-question`,
    status: `unit-${this.n}-status`,
    note: `unit-${this.n}-note`,
  };

  private readonly brokenButton = viewChild<ElementRef<HTMLElement>>("brokenButton");
  private readonly worksButton = viewChild<ElementRef<HTMLElement>>("worksButton");
  private readonly questionText = viewChild<ElementRef<HTMLElement>>("questionText");
  private readonly statusLine = viewChild<ElementRef<HTMLElement>>("statusLine");
  private readonly answerActions = viewChild<ElementRef<HTMLElement>>("answerActions");
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly nameLine = viewChild<ElementRef<HTMLElement>>("nameLine");

  protected readonly question = signal<Question | null>(null);

  protected readonly issue = computed(() => openIssue(this.unit()));
  protected readonly name = computed(() => unitName(this.unit().asset));
  protected readonly kindWord = computed(() => classWord(this.unit().asset));
  protected readonly spoken = computed(() => spokenUnit(this.unit().asset));
  private readonly teamMarked = computed(() => this.unit().code === "TEAM_MAINTENANCE");
  /** The unit page, from a row on the station page (spec 7.6). */
  protected readonly historyLink = computed(() => {
    const stationId = this.actions.station()?.id;
    if (this.inSheet() || this.onPage() || !stationId) return null;
    return ["/station", stationId, "unit", this.unit().asset.id];
  });

  /** "Updated 20 min ago" (with the riders as text while reporting is paused), the return date and
   *  the unchecked line. */
  protected readonly infoLines = computed(() => {
    const unit = this.unit();
    const now = this.actions.now();
    // A team mark's own label already says who marked it and when.
    const teamMarkOnly = unit.code === "TEAM_MAINTENANCE" && !this.issue();
    const updated =
      this.actions.reportingOpen() || teamMarkOnly
        ? updatedLine(unit, now)
        : (evidenceText(unit, now) ?? updatedLine(unit, now));
    return [updated, expectedBackLine(unit, now), uncheckedLine(unit.asset)].filter(
      (line): line is string => line !== null,
    );
  });

  protected readonly rowState = computed(() => this.actions.rowState(this.unit().asset.id));
  protected readonly busy = computed(() => {
    const kind = this.rowState()?.kind;
    return kind === "sending" || kind === "signing-in" || !this.actions.authKnown();
  });
  protected readonly canSayBroken = computed(() => this.unit().viewerCanSayBroken && !this.busy());
  protected readonly canSayWorks = computed(() => this.unit().viewerCanSayWorks && !this.busy());

  /** "Still broken?" over the vote buttons after a quiet spell, while the viewer can answer. */
  protected readonly askStillBroken = computed(() => {
    const issue = this.issue();
    const rules = this.actions.rules();
    return (
      !!issue &&
      !!rules &&
      (this.canSayBroken() || this.canSayWorks()) &&
      stillBrokenDue(issue, rules, this.actions.now())
    );
  });

  /** A moderator on the unit's own page: the buttons say what their claim does (spec 7.10). */
  private readonly moderates = computed(() => this.onPage() && this.actions.isModerator());

  protected readonly brokenText = computed(() => this.buttonText("BROKEN"));
  protected readonly worksText = computed(() => this.buttonText("WORKS"));
  protected readonly brokenName = computed(() => this.buttonName("BROKEN"));
  protected readonly worksName = computed(() => this.buttonName("WORKS"));

  /** The lines under the buttons, each read out with its own button (`aria-describedby`, spec
   *  9.4): "Your vote" with the selected side, the "works" lines with **It works now**. */
  protected readonly voteLines = computed(() => {
    const issue = this.issue();
    const rules = this.actions.rules();
    const now = this.actions.now();
    const lines: Array<{ id: string; text: string; testId: string; side: VoteSide | null }> = [];
    const add = (text: string | null, testId: string, side: VoteSide | null): void => {
      if (text) lines.push({ id: `unit-${this.n}-${testId}`, text, testId, side });
    };
    if (issue) {
      if (this.moderates()) add(tallyLine(issue), "tally", null);
      add(yourVoteLine(issue, now), "your-vote", issue.mySide === "WORKS" ? "WORKS" : "BROKEN");
      add(worksNotCounted(issue) ? FAULT_TEXT.worksNotCounted : null, "works-not-counted", "WORKS");
      add(rules ? worksNeededLine(issue, rules, this.teamMarked()) : null, "works-needed", "WORKS");
    }
    if (this.actions.authKnown() && !this.actions.isSignedIn()) {
      add(FAULT_TEXT.signedOutHint, "signed-out-hint", null);
    }
    return lines;
  });
  protected readonly brokenDescribedBy = computed(() => this.describedBy("BROKEN"));
  protected readonly worksDescribedBy = computed(() => this.describedBy("WORKS"));

  /** The viewer's own latest entry, while it can still be undone. */
  protected readonly undoEntry = computed(() => {
    const entry = this.unit().myLastEntry;
    const minutes = this.actions.rules()?.undoMinutes;
    if (!entry || minutes === undefined || (entry.kind !== "BROKEN" && entry.kind !== "WORKS")) {
      return null;
    }
    const at = klInstant(entry.at);
    return !Number.isNaN(at) && this.actions.now() - at < minutes * 60_000 ? entry : null;
  });

  protected readonly statusText = computed(() => {
    const state = this.rowState();
    switch (state?.kind) {
      case "signing-in":
        return "Signing in…";
      case "sending":
        return FAULT_TEXT.sending;
      case "message":
        return state.text;
      case "not-sent":
        return `Not sent: ${this.notSentWhat()}.`;
      case "not-signed-in":
        return state.note ? `${FAULT_TEXT.notSignedIn} ${state.note}` : FAULT_TEXT.notSignedIn;
      default:
        return "";
    }
  });

  /** "'Still broken' for lift KJ: …", what a kept send was. */
  protected readonly notSentWhat = computed(() => {
    const state = this.rowState();
    return state?.kind === "not-sent" ? keptSendText(state.pending) : "";
  });

  /** A "works" sent now would be a team claim, whose note moderators alone read. */
  private readonly takesTeamNote = computed(
    () => this.actions.notesOpen() && this.teamMarked() && !this.issue(),
  );
  /** The note box of that claim (spec 7.4). Kept for a question asked with it, so a re-read does
   *  not pull it from under the typing: "Yes" then checks it still applies. */
  protected readonly teamNote = computed(() => {
    const question = this.question();
    return question?.kind === "works" && !!question.noted && this.actions.notesOpen();
  });
  protected readonly teamKey = computed(() => draftKey("team", this.unit().asset.id));

  protected readonly worksQuestionText = computed(() =>
    worksQuestion(this.unit().asset.assetType, this.actions.isModerator(), this.teamMarked()),
  );
  protected readonly problems = computed(() => this.problemsOf(this.unit().asset.assetType));

  /** The works question's two answers, `true` for "Yes". "Yes" is not where the thumb just tapped
   *  (spec 7.4): It works now sits on the right, except in the sheet of a unit with no open issue,
   *  where it stands alone on the left. Where the answers stack (large text), "Yes" is the lower one
   *  (`flex-wrap-reverse` when it comes first): the upper one lands where It works now was.
   *  Decided when the question opens: a re-read must not swap the answers under the finger. */
  protected readonly yesNo = computed(() => {
    this.question();
    return untracked(() => (this.inSheet() && !this.issue() ? [false, true] : [true, false]));
  });

  private describedBy(side: VoteSide): string {
    const lines = this.voteLines().filter((line) => line.side === null || line.side === side);
    return [...lines.map((line) => line.id), this.ids.status].join(" ");
  }

  private buttonText(side: VoteSide): string {
    if (this.moderates()) return MODERATOR_VOTE_TEXT[side];
    return voteText(side, this.countOn(side));
  }

  /** A moderator's tally is read as the line under the buttons, not as part of their names. */
  private buttonName(side: VoteSide): string {
    const mine = this.issue()?.mySide === side;
    const { asset } = this.unit();
    return this.moderates()
      ? voteName(side, 0, mine, asset, MODERATOR_VOTE_TEXT[side])
      : voteName(side, this.countOn(side), mine, asset);
  }

  private countOn(side: VoteSide): number {
    const issue = this.issue();
    return (side === "BROKEN" ? issue?.stillBrokenCount : issue?.worksCount) ?? 0;
  }

  protected undoName(kind: string): string {
    if (kind !== "WORKS") return `Undo your report on ${this.spoken()}`;
    const words = this.moderates() ? MODERATOR_VOTE_TEXT.WORKS : "It works now";
    return `Undo your '${words}' on ${this.spoken()}`;
  }

  protected onStillBroken(): void {
    if (!this.canSayBroken()) return;
    // An escalator names its problem; a lift needs no dialog (spec 7.3).
    if (this.problems().length > 1) {
      this.ask({ kind: "problem" });
      return;
    }
    this.track(this.actions.send(this.actions.brokenDraft(this.unit())), "BROKEN");
  }

  protected sendBroken(problem: string): void {
    const draft = this.actions.brokenDraft(this.unit(), { problem });
    this.closeQuestion("broken");
    this.track(this.actions.send(draft), "BROKEN");
  }

  protected onReportBroken(): void {
    if (this.canSayBroken()) this.reportBroken.emit();
  }

  protected onWorks(): void {
    if (this.canSayWorks()) this.ask(this.worksNow());
  }

  /** A showing of the "works" question: what it is about is captured as it appears. */
  private worksNow(): Question {
    return {
      kind: "works",
      retry: null,
      seen: this.issue()?.lastBrokenAt,
      noted: this.takesTeamNote(),
    };
  }

  protected confirmWorks(withNote = true): void {
    const question = this.question();
    if (question?.kind !== "works") return;
    // A typed note the claim can no longer take: nothing goes without it unless the rider says so.
    if (withNote && this.keepLostNote()) {
      this.closeQuestion("works");
      this.actions.sayNoteNotSent(this.unit().asset.id);
      this.showAnswer();
      return;
    }
    // The key is made at this tap (the one that sends), or reused from the send being retried.
    const retry = question.retry;
    const note = this.teamNote() ? this.actions.noteToSend(this.teamKey(), withNote) : undefined;
    this.closeQuestion("works");
    if (!retry) {
      const draft = this.actions.worksDraft(this.unit(), note, question.seen);
      this.track(this.actions.send(draft), "WORKS");
    } else if (this.isCurrent(retry)) this.track(this.actions.retry(retry), "WORKS");
  }

  protected cancelWorks(): void {
    this.keepLostNote();
    this.closeQuestion("works");
  }

  /** A re-read can take the team claim from under its filled box. The text is then marked unsent,
   *  so it stays on the row to be read. `false` when there is nothing to lose. */
  private keepLostNote(): boolean {
    const question = this.question();
    if (question?.kind !== "works" || !question.noted || this.takesTeamNote()) return false;
    const text = this.actions.drafts.text(this.teamKey());
    if (isBlankNote(text)) return false;
    this.actions.drafts.keep(this.teamKey(), text);
    return true;
  }

  protected confirmStillBroken(): void {
    const question = this.question();
    if (question?.kind !== "still-broken") return;
    this.closeQuestion("broken");
    if (this.isCurrent(question.pending)) {
      this.track(this.actions.retry(question.pending), question.pending.kind);
    }
  }

  protected discardAsked(): void {
    const question = this.question();
    if (question?.kind === "still-broken" && this.isCurrent(question.pending)) {
      this.actions.discard(question.pending);
    }
    this.closeQuestion("broken");
  }

  /** Whether the kept send a question was asked about is still this row's "Not sent": not sent,
   *  discarded or dropped with its account since, it must not go (or be discarded) now. */
  private isCurrent(pending: PendingSend): boolean {
    const state = this.rowState();
    return state?.kind === "not-sent" && state.pending.input.clientKey === pending.input.clientKey;
  }

  protected onUndo(entryId: string): void {
    if (this.busy()) return;
    void this.actions.undo(this.unit().asset.id, entryId).then(() => {
      this.keepFocus();
      this.showAnswer();
    });
  }

  protected onRetry(): void {
    const state = this.rowState();
    if (state?.kind !== "not-sent") return;
    const pending = state.pending;
    if (pending.kind === "WORKS") {
      this.ask({ kind: "works", retry: pending });
    } else if (Date.now() - pending.tappedAt > 3_600_000) {
      this.ask({ kind: "still-broken", pending });
    } else {
      // The button goes as the tap is taken up: its answer comes on the status line.
      this.focusLater(() => this.statusLine());
      this.track(this.actions.retry(pending), pending.kind);
    }
  }

  protected onDiscard(): void {
    const state = this.rowState();
    if (state?.kind === "not-sent") this.actions.discard(state.pending);
    afterNextRender(() => this.focus(), { injector: this.injector });
  }

  protected onTryAgain(): void {
    const state = this.rowState();
    if (state?.kind !== "not-signed-in") return;
    this.focusLater(() => this.statusLine());
    this.track(this.actions.send(state.draft), state.draft.kind);
  }

  /** Tells the host when the server took the send. */
  private track(send: Promise<AssetReportResult | null>, kind: "BROKEN" | "WORKS"): void {
    void send.then((result) => {
      // The re-read after a send can drop this row (the unit is gone): emitting then only warns.
      if (this.destroyRef.destroyed) return;
      if (result) this.sent.emit({ kind, result });
      // A team mark's note was refused: ask again, with the text still in its box. Not once an issue
      // is open: the box would be gone, so the text is shown as not sent instead.
      const refused = result?.error === "NOTE_REJECTED" || result?.error === "NOTE_HELD";
      if (refused && kind === "WORKS" && this.teamMarked() && !this.issue()) {
        this.question.set(this.worksNow());
      }
      this.afterNote();
    });
  }

  /** After a note or a vote is answered: focus is put back, and the answer brought into view. */
  protected afterNote(): void {
    this.keepFocus();
    this.showAnswer();
  }

  /**
   * Brings focus back to this row after the control that had it went (spec 9.4): to its first
   * button, else to the answer on its status line, else to its name. `false` when it has none
   * (the unit page's row, which names no unit).
   */
  focus(): boolean {
    const target =
      this.brokenButton() ??
      this.worksButton() ??
      (this.statusText() ? this.statusLine() : this.nameLine());
    target?.nativeElement.focus();
    return target !== undefined;
  }

  /** The re-read after a tap can remove the button that had focus. Focus the rider has moved
   *  elsewhere stays where it is. */
  private keepFocus(): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        if (document.activeElement === document.body) this.focus();
      },
      { injector: this.injector },
    );
  }

  /**
   * A tap's answer can land under the sticky report bar, or past the end of the sheet: bring it into
   * view, with its Retry and Discard. A rider who has moved elsewhere is left there. `tapped` is a
   * button outside this row that sent for it (the sheet's Send).
   */
  showAnswer(tapped?: Element | null): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        const active = document.activeElement;
        const elsewhere =
          !!active && active !== document.body && active !== tapped && !this.host.contains(active);
        if (elsewhere || !this.statusText()) return;
        // jsdom has no scrollIntoView. The status line goes last: it wins when both do not fit.
        this.answerActions()?.nativeElement.scrollIntoView?.({ block: "nearest" });
        this.statusLine()?.nativeElement.scrollIntoView?.({ block: "nearest" });
      },
      { injector: this.injector },
    );
  }

  /** Shows a question and moves focus to it (spec 9.4). */
  private ask(question: Question): void {
    this.question.set(question);
    this.focusLater(() => this.questionText());
  }

  /** Hides the question and gives focus back to the button that asked it. */
  protected closeQuestion(back: "works" | "broken"): void {
    this.question.set(null);
    afterNextRender(
      () => {
        const works = back === "works" ? this.worksButton() : undefined;
        const button = works ?? this.brokenButton();
        if (button) button.nativeElement.focus();
        else this.focus();
      },
      { injector: this.injector },
    );
  }

  private focusLater(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  private problemsOf(assetType: string) {
    return this.actions.classes().find((c) => c.code === assetType)?.problems ?? [];
  }
}
