import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronDown } from "@ng-icons/lucide";

import { graphqlResource } from "../../../core/graphql/graphql-client";
import { OsmCredit, fromOsm } from "../../../domain-ui/osm-credit/osm-credit";
import { HlmButton } from "../../../ui/button/button";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { FaultActionsService } from "../data/fault-actions.service";
import type { FaultAsset, TimelineIssue } from "../data/fault.queries";
import {
  FAULT_TEXT,
  classLabel,
  classedName,
  dayText,
  openIssue,
  spokenUnit,
  uncheckedLine,
} from "../data/status-labels.util";
import { noteClaimText } from "../data/timeline.util";
import {
  MERGE_TARGETS_QUERY,
  TO_REVIEW_QUERY,
  type DismissReason,
  type MergeTarget,
  type MergeTargetsData,
  type ModeratedEntry,
  type ToReviewData,
} from "./moderation.queries";
import { ModerationService, type ModerationAnswer } from "./moderation.service";
import { MOD_TEXT, QUEUE_CAP } from "./moderation.util";
import { ModeratorNoteComponent } from "./moderator-note.component";

/** What is being asked under **More**; `merge` and then `sure` are the two confirmations. */
type Question =
  | { kind: "dismiss"; issueId: string; seenLastBrokenAt: string }
  | { kind: "pick" }
  | { kind: "merge" | "sure"; target: MergeTarget };

const DISMISSED: Readonly<Record<DismissReason, string>> = {
  INVALID: "Dismissed as a wrong report. No list shows it now.",
  DUPLICATE: "Dismissed as a duplicate. No list shows it now.",
};

let nextId = 0;

/**
 * A moderator's **More** on the unit page (product spec 7.10, 9.4): **Dismiss**, **Mark reviewed**,
 * **Verify unit** and back, **Same as…**, and the "It works now" claims waiting on a team-marked
 * unit. The page renders it for a moderator only, and loads it lazily.
 *
 * Words follow the server: "Sending" until the board is read again. It stays when the action takes
 * the unit away, so a dismissal keeps its **Undo** (and a hidden unit its **Show again**) while the
 * moderator stays. A refusal of the account takes every moderator control; the page says why.
 */
@Component({
  selector: "app-moderator-tools",
  imports: [RouterLink, NgIcon, HlmButton, RetryBannerComponent, ModeratorNoteComponent, OsmCredit],
  providers: [provideIcons({ lucideChevronDown })],
  host: { class: "contents", "data-testid": "moderator-tools" },
  template: `
    @if (hasMore()) {
      <div class="flex flex-col items-start gap-3">
        <button
          hlmBtn
          size="xl"
          variant="outline"
          [attr.aria-label]="'More moderator actions, ' + spoken()"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="id + '-more'"
          (click)="toggle()"
          data-testid="mod-more"
        >
          More
          <ng-icon
            name="lucideChevronDown"
            class="size-4 transition-transform motion-reduce:transition-none"
            [class.rotate-180]="open()"
            aria-hidden="true"
          />
        </button>
        <div [id]="id + '-more'" class="flex flex-col gap-3 self-stretch" [hidden]="!open()">
          @if (open()) {
            @switch (step()) {
              @case ("dismiss") {
                <div
                  role="group"
                  [attr.aria-labelledby]="id + '-question'"
                  class="flex flex-col gap-3"
                >
                  <p
                    #questionLine
                    [id]="id + '-question'"
                    tabindex="-1"
                    class="text-base font-medium outline-none"
                    data-testid="mod-question"
                  >
                    Why dismiss this report?
                  </p>
                  <div class="flex flex-wrap gap-3">
                    <button
                      hlmBtn
                      size="xl"
                      (click)="dismiss('INVALID')"
                      data-testid="mod-dismiss-invalid"
                    >
                      Wrong report
                    </button>
                    <button
                      hlmBtn
                      size="xl"
                      (click)="dismiss('DUPLICATE')"
                      data-testid="mod-dismiss-duplicate"
                    >
                      Duplicate
                    </button>
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      (click)="back()"
                      data-testid="mod-back"
                    >
                      Go back
                    </button>
                  </div>
                </div>
              }
              @case ("pick") {
                <div
                  role="group"
                  [attr.aria-labelledby]="id + '-question'"
                  class="flex flex-col items-start gap-3"
                >
                  <p
                    #questionLine
                    [id]="id + '-question'"
                    tabindex="-1"
                    class="text-base font-medium outline-none"
                    data-testid="mod-question"
                  >
                    Which unit is it the same as?
                  </p>
                  @if (targets(); as list) {
                    @for (target of list; track target.id) {
                      <button
                        hlmBtn
                        size="xl"
                        variant="outline"
                        class="flex-col items-start text-left wrap-anywhere"
                        (click)="ask({ kind: 'merge', target })"
                        data-testid="mod-merge-target"
                      >
                        <span>{{ name(target) }}</span>
                        &ngsp;
                        @if (target.longDescription) {
                          <span class="text-muted-foreground font-normal">
                            {{ target.longDescription }}
                          </span>
                          &ngsp;
                        }
                        @if (unchecked(target); as line) {
                          <span class="text-muted-foreground font-normal">{{ line }}</span>
                        }
                      </button>
                    } @empty {
                      <p class="text-base">No other {{ classNoun() }} at this station.</p>
                    }
                  } @else if (stationUnits.hasError()) {
                    <app-retry-banner [resource]="stationUnits" message="Couldn't load units." />
                  } @else {
                    <p class="text-muted-foreground text-base">Loading units…</p>
                  }
                  <button hlmBtn size="xl" variant="ghost" (click)="back()" data-testid="mod-back">
                    Go back
                  </button>
                </div>
              }
              @case ("merge") {
                <div
                  role="group"
                  [attr.aria-labelledby]="id + '-question'"
                  class="flex flex-col gap-3"
                >
                  <!-- With the picked row's own lines: names alike are common. -->
                  <p
                    #questionLine
                    [id]="id + '-question'"
                    tabindex="-1"
                    class="text-base font-medium wrap-anywhere outline-none"
                    data-testid="mod-question"
                  >
                    Keep {{ name(target()!) }} and remove this entry? Its reports move there. This
                    cannot be undone. &ngsp;
                    @if (target()!.longDescription) {
                      <span class="text-muted-foreground block font-normal">
                        {{ target()!.longDescription }}
                      </span>
                      &ngsp;
                    }
                    @if (unchecked(target()!); as line) {
                      <span class="text-muted-foreground block font-normal">{{ line }}</span>
                    }
                  </p>
                  <div class="flex flex-wrap gap-3">
                    <button
                      hlmBtn
                      size="xl"
                      (click)="ask({ kind: 'sure', target: target()! })"
                      data-testid="mod-merge-continue"
                    >
                      Merge
                    </button>
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      (click)="back()"
                      data-testid="mod-back"
                    >
                      Go back
                    </button>
                  </div>
                </div>
              }
              @case ("sure") {
                <div
                  role="group"
                  [attr.aria-labelledby]="id + '-question'"
                  class="flex flex-col gap-3"
                >
                  <p
                    #questionLine
                    [id]="id + '-question'"
                    tabindex="-1"
                    class="text-base font-medium wrap-anywhere outline-none"
                    data-testid="mod-question"
                  >
                    Are you sure you want to merge into {{ name(target()!) }}? Merging cannot be
                    undone.
                  </p>
                  <!-- "Yes" is not where "Merge" was, so a double tap does not merge. -->
                  <div class="flex flex-wrap gap-3">
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      (click)="back()"
                      data-testid="mod-back"
                    >
                      Go back
                    </button>
                    <button hlmBtn size="xl" (click)="merge()" data-testid="mod-merge-yes">
                      Yes, merge them
                    </button>
                  </div>
                </div>
              }
              @default {
                <div class="flex flex-wrap gap-3">
                  @if (issue(); as issue) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="aria-disabled:opacity-50"
                      [attr.aria-disabled]="busy() || null"
                      [attr.aria-label]="'Dismiss, ' + spoken()"
                      (click)="askDismiss(issue)"
                      data-testid="mod-dismiss"
                    >
                      Dismiss
                    </button>
                  }
                  @for (issue of reviewable(); track issue.id) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="aria-disabled:opacity-50"
                      [attr.aria-disabled]="busy() || null"
                      [attr.aria-label]="reviewLabel(issue) + ', ' + spoken()"
                      (click)="markReviewed(issue)"
                      data-testid="mod-review"
                    >
                      {{ reviewLabel(issue) }}
                    </button>
                  }
                  @if (canVerify()) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="aria-disabled:opacity-50"
                      [attr.aria-disabled]="busy() || null"
                      [attr.aria-label]="'Verify unit, ' + spoken()"
                      (click)="verify(true)"
                      data-testid="mod-verify"
                    >
                      Verify unit
                    </button>
                  }
                  @if (canUnverify()) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="aria-disabled:opacity-50"
                      [attr.aria-disabled]="busy() || null"
                      [attr.aria-label]="'Back to unverified, ' + spoken()"
                      (click)="verify(false)"
                      data-testid="mod-unverify"
                    >
                      Back to unverified
                    </button>
                  }
                  @if (canMerge()) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="aria-disabled:opacity-50"
                      [attr.aria-disabled]="busy() || null"
                      [attr.aria-label]="'Same as…, ' + spoken()"
                      (click)="askMerge()"
                      data-testid="mod-merge"
                    >
                      Same as…
                    </button>
                  }
                </div>
              }
            }
            @if (teamMarked()) {
              <div role="group" [attr.aria-labelledby]="id + '-claims'" class="flex flex-col gap-3">
                <p [id]="id + '-claims'" class="text-base font-medium">
                  'It works now' on the team mark
                </p>
                @if (claimsHere(); as list) {
                  @for (claim of list; track claim.id) {
                    <div class="flex flex-col gap-1" data-testid="mod-claim">
                      <p class="text-muted-foreground text-sm">{{ claimText(claim) }}:</p>
                      <app-moderator-note
                        [entry]="claim"
                        [about]="claimText(claim) + ', ' + spoken()"
                        [teamClaim]="true"
                        [notesShown]="actions.notesShown()"
                        (answered)="claimAnswered($event)"
                      />
                    </div>
                  } @empty {
                    <p class="text-base">No 'It works now' waiting for this unit.</p>
                  }
                  @if (claimsCut()) {
                    <p class="text-muted-foreground text-sm">
                      Only the {{ cap }} oldest claims of all stations are read.
                    </p>
                  }
                } @else if (claims.hasError()) {
                  <app-retry-banner [resource]="claims" message="Couldn't load claims." />
                } @else {
                  <p class="text-muted-foreground text-base">Loading claims…</p>
                }
              </div>
            }
          }
        </div>
      </div>
    }

    <!-- Exists before its text changes, and outlives the unit (spec 9.4). -->
    <p
      #answerLine
      role="status"
      tabindex="-1"
      class="text-base font-medium outline-none"
      [class.sr-only]="!answer()"
      data-testid="mod-answer"
    >
      {{ answer() }}
    </p>

    @if (undoable() || showAgain() || merged()) {
      <div class="flex flex-wrap gap-3">
        @if (undoable()) {
          <button
            hlmBtn
            size="xl"
            variant="outline"
            class="aria-disabled:opacity-50"
            [attr.aria-disabled]="busy() || null"
            [attr.aria-label]="'Undo the dismissal, ' + spoken()"
            (click)="undo()"
            data-testid="mod-undo"
          >
            Undo
          </button>
        }
        @if (showAgain()) {
          <button
            hlmBtn
            size="xl"
            variant="outline"
            class="aria-disabled:opacity-50"
            [attr.aria-disabled]="busy() || null"
            [attr.aria-label]="'Show again, ' + spoken()"
            (click)="unhide()"
            data-testid="mod-show-again"
          >
            Show again
          </button>
        }
        @if (merged(); as kept) {
          <a
            hlmBtn
            size="xl"
            variant="outline"
            [routerLink]="['/station', actions.station()?.id, 'unit', kept.id]"
            data-testid="mod-merged-link"
          >
            Open {{ kept.name }}
          </a>
        }
      </div>
    }

    @if (credited()) {
      <osm-credit />
    }
  `,
})
export class ModeratorToolsComponent {
  readonly assetId = input.required<string>();
  /** The unit's issues as the page has them: the open one, the last closed and the listed ones. */
  readonly issues = input<readonly TimelineIssue[]>([]);

  protected readonly actions = inject(FaultActionsService);
  private readonly moderation = inject(ModerationService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly id = `moderator-tools-${nextId++}`;
  protected readonly cap = QUEUE_CAP;

  private readonly questionLine = viewChild<ElementRef<HTMLElement>>("questionLine");
  private readonly answerLine = viewChild<ElementRef<HTMLElement>>("answerLine");

  protected readonly open = signal(false);
  private readonly question = signal<Question | null>(null);
  protected readonly step = computed(() => this.question()?.kind ?? null);
  protected readonly target = computed(() => {
    const question = this.question();
    return question && "target" in question ? question.target : null;
  });
  /** The button that opened the question, which gets the focus back. */
  private asker = "mod-more";
  protected readonly busy = signal(false);
  protected readonly answer = signal("");
  private readonly dismissal = signal<{ entryId: string; at: number } | null>(null);
  /** A dismissal or an unverify here may have hidden the unit. */
  private readonly hid = signal(false);
  protected readonly merged = signal<{
    id: string;
    name: string;
    source: MergeTarget["source"];
  } | null>(null);
  /** Reviewed here: an older page's copy of the issue is not read again. */
  private readonly reviewed = signal<ReadonlySet<TimelineIssue>>(new Set());

  private readonly unit = computed(() => this.actions.units()?.[0] ?? null);
  /** The unit's name for the buttons, kept once the unit has gone. */
  protected readonly spoken = linkedSignal<FaultAsset | null, string>({
    source: () => this.unit()?.asset ?? null,
    computation: (asset, previous) => (asset ? spokenUnit(asset) : (previous?.value ?? "")),
  });
  protected readonly classNoun = computed(() =>
    classLabel(this.unit()?.asset.assetType ?? "").toLowerCase(),
  );
  protected readonly issue = computed(() => {
    const unit = this.unit();
    return unit ? openIssue(unit) : null;
  });
  protected readonly reviewable = computed(() => {
    const byId = new Map<string, TimelineIssue>();
    for (const issue of this.issues()) {
      if (!byId.has(issue.id)) byId.set(issue.id, issue);
    }
    return [...byId.values()].filter(
      (issue) => issue.needsReview === true && !this.reviewed().has(issue),
    );
  });
  protected readonly canVerify = computed(() => this.unit()?.asset.isVerified === false);
  protected readonly canUnverify = computed(() => {
    const asset = this.unit()?.asset;
    return !!asset?.isVerified && asset.source !== "TEAM";
  });
  protected readonly teamMarked = computed(() => this.unit()?.code === "TEAM_MAINTENANCE");
  /** Merging is for unverified units without a team mark. */
  protected readonly canMerge = computed(() => this.canVerify() && !this.teamMarked());
  protected readonly hasMore = computed(
    () =>
      !!this.unit() &&
      (!!this.issue() ||
        this.reviewable().length > 0 ||
        this.canVerify() ||
        this.canUnverify() ||
        this.teamMarked()),
  );
  /** A dismissal can be undone for as long as a rider's claim can (spec 7.10). */
  protected readonly undoable = computed(() => {
    const dismissal = this.dismissal();
    const minutes = this.actions.rules()?.undoMinutes ?? 0;
    return !!dismissal && this.actions.now() - dismissal.at < minutes * 60_000;
  });
  protected readonly showAgain = computed(() => this.hid() && !this.unit());

  private readonly merging = computed(() => {
    const step = this.step();
    return step === "pick" || step === "merge" || step === "sure";
  });
  private readonly stationId = computed(() => this.actions.station()?.id);
  protected readonly stationUnits = graphqlResource<MergeTargetsData, { stationId: string }>(
    () => {
      const stationId = this.stationId();
      return this.merging() && stationId
        ? { query: MERGE_TARGETS_QUERY, variables: { stationId } }
        : undefined;
    },
    { authenticated: "when-possible" },
  );
  /** The station's other units of the same class; `null` until they are read. */
  protected readonly targets = computed(() => {
    const units = this.stationUnits.data()?.unitBoard;
    const type = this.unit()?.asset.assetType;
    if (!units) return null;
    return units
      .map(({ asset }) => asset)
      .filter((asset) => asset.id !== this.assetId() && asset.assetType === type);
  });

  /** A unit named here is from OpenStreetMap: one to pick, the one picked or the one kept. */
  protected readonly credited = computed(() => {
    const listed = this.step() === "pick" ? (this.targets() ?? []) : [];
    return [...listed, this.target(), this.merged()].some((unit) => !!unit && fromOsm(unit));
  });

  /** The unit board lists no claim waiting on a team mark: they come from To review's list. */
  private readonly claimsWanted = computed(() => this.open() && this.teamMarked());
  protected readonly claims = graphqlResource<ToReviewData>(
    () => (this.claimsWanted() ? { query: TO_REVIEW_QUERY } : undefined),
    { authenticated: true },
  );
  private readonly allClaims = computed(
    () =>
      this.claims
        .data()
        ?.assetModerationQueue.filter((item) => item.reason === "TEAM_MARK_CLAIM") ?? null,
  );
  protected readonly claimsHere = computed(
    () =>
      this.allClaims()?.flatMap((item) =>
        item.asset.id === this.assetId() && item.entry ? [item.entry] : [],
      ) ?? null,
  );
  protected readonly claimsCut = computed(() => (this.allClaims()?.length ?? 0) >= QUEUE_CAP);

  constructor() {
    effect(() => {
      if (!this.claims.errors()?.some((error) => error.message === "Moderators only.")) return;
      untracked(() => this.lose(MOD_TEXT.notModerator));
    });
  }

  protected name(asset: MergeTarget): string {
    return classedName(asset);
  }

  protected unchecked(asset: MergeTarget): string | null {
    return uncheckedLine(asset);
  }

  protected claimText(entry: ModeratedEntry): string {
    return noteClaimText(entry, this.actions.now());
  }

  protected reviewLabel(issue: TimelineIssue): string {
    return issue.closedAt === null
      ? "Mark reviewed"
      : `Mark reviewed (opened ${dayText(issue.openedAt, this.actions.now())})`;
  }

  protected toggle(): void {
    this.open.update((open) => !open);
    this.question.set(null);
  }

  protected askDismiss(issue: { id: string; lastBrokenAt: string }): void {
    if (this.busy()) return;
    this.asker = "mod-dismiss";
    // What was on screen when it asked: a newer "broken" then answers "This changed".
    this.ask({ kind: "dismiss", issueId: issue.id, seenLastBrokenAt: issue.lastBrokenAt });
  }

  protected askMerge(): void {
    if (this.busy()) return;
    this.asker = "mod-merge";
    this.ask({ kind: "pick" });
  }

  protected ask(question: Question): void {
    this.question.set(question);
    this.focusLater(() => this.questionLine()?.nativeElement);
  }

  protected back(): void {
    this.question.set(null);
    this.focusLater(() => this.host.querySelector<HTMLElement>(`[data-testid="${this.asker}"]`));
  }

  protected dismiss(reason: DismissReason): void {
    const question = this.question();
    if (question?.kind !== "dismiss") return;
    const { issueId, seenLastBrokenAt } = question;
    void this.run(
      () =>
        this.moderation.issue({ issueId, dismiss: reason, seenLastBrokenAt }, DISMISSED[reason]),
      ({ entryId }) => {
        this.dismissal.set(entryId ? { entryId, at: Date.now() } : null);
        this.hid.set(true);
      },
    );
  }

  protected markReviewed(issue: TimelineIssue): void {
    void this.run(
      () => this.moderation.issue({ issueId: issue.id, markReviewed: true }, "Marked reviewed."),
      () => this.reviewed.update((seen) => new Set(seen).add(issue)),
    );
  }

  protected verify(verify: boolean): void {
    const done = verify ? "Unit verified." : "Unit is unverified again.";
    void this.run(
      () => this.moderation.unit({ assetId: this.assetId(), verify }, done),
      () => {
        if (verify) return;
        // An unverified rider unit with nothing but dismissed reports is hidden (spec 7.10).
        this.hid.set(true);
        if (!this.unit()) this.answer.set(`${done} It is hidden now.`);
      },
    );
  }

  protected merge(): void {
    const target = this.target();
    if (!target) return;
    const name = classedName(target);
    void this.run(
      () =>
        this.moderation.unit(
          { assetId: this.assetId(), mergeIntoAssetId: target.id },
          `Merged into ${name}.`,
        ),
      ({ assetId }) => this.merged.set({ id: assetId ?? target.id, name, source: target.source }),
    );
  }

  protected undo(): void {
    const dismissal = this.dismissal();
    if (!dismissal) return;
    void this.run(
      () => this.moderation.undo(dismissal.entryId, this.actions.rules()),
      () => {
        this.dismissal.set(null);
        this.hid.set(false);
        this.answer.set("Undone. The report is back.");
      },
    );
  }

  protected unhide(): void {
    void this.run(
      () => this.moderation.unit({ assetId: this.assetId(), hide: false }, "Shown again."),
      () => this.hid.set(false),
    );
  }

  /** A team claim was marked seen, or its note hidden. */
  protected async claimAnswered(answer: ModerationAnswer): Promise<void> {
    this.say(answer.status === "failed" ? answer.text : FAULT_TEXT.sending);
    if (answer.status === "failed") return;
    await this.settle(answer);
    if (!this.destroyRef.destroyed && answer.status !== "lost") this.claims.reload();
  }

  private async run(
    send: () => Promise<ModerationAnswer | null>,
    done: (answer: ModerationAnswer) => void,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.question.set(null);
    this.say(FAULT_TEXT.sending);
    await this.settle(await send(), done);
    if (!this.destroyRef.destroyed) this.busy.set(false);
  }

  /** Words an answer once the board is read again; `null` is another account's, said to nobody. */
  private async settle(
    answer: ModerationAnswer | null,
    done: (answer: ModerationAnswer) => void = () => undefined,
  ): Promise<void> {
    if (this.destroyRef.destroyed) return;
    if (!answer) {
      this.answer.set("");
      return;
    }
    if (answer.status === "lost") {
      this.lose(answer.text);
      return;
    }
    if (answer.status !== "failed") await this.actions.refresh();
    if (this.destroyRef.destroyed) return;
    this.answer.set(answer.text);
    if (answer.status === "done") done(answer);
  }

  /** This account may not moderate now: every moderator control goes. */
  private lose(text: string): void {
    this.actions.refuseModerator(text);
    void this.actions.refresh();
  }

  /** The button that had the focus may go: the line that says what happened takes it. */
  private say(text: string): void {
    this.answer.set(text);
    this.focusLater(() => this.answerLine()?.nativeElement);
  }

  private focusLater(target: () => HTMLElement | null | undefined): void {
    afterNextRender(() => target()?.focus(), { injector: this.injector });
  }
}
