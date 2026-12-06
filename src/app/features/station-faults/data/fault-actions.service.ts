import {
  DestroyRef,
  ErrorHandler,
  Injectable,
  InjectionToken,
  Injector,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
} from "@angular/core";

import { AuthService } from "../../../core/auth/auth.service";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import {
  GraphQLClient,
  GraphQLRequestError,
  graphqlResource,
} from "../../../core/graphql/graphql-client";
import { isRetryableSendFailure } from "../../../core/offline/report-outbox.service";
import {
  readStorageItem,
  removeStorageItem,
  writeStorageItem,
} from "../../../core/util/web-storage.util";
import { environment } from "../../../../environments/environment";
import {
  ADD_MY_ASSET_NOTE_MUTATION,
  FLAG_ASSET_NOTE_MUTATION,
  REMOVE_MY_ASSET_NOTE_MUTATION,
  REPORT_ASSET_PROBLEM_MUTATION,
  REPORT_ASSET_WORKING_MUTATION,
  RETRACT_ASSET_ENTRY_MUTATION,
  STATION_BOARD_QUERY,
  UNIT_BOARD_QUERY,
  type AddMyAssetNoteData,
  type AssetReportError,
  type AssetReportOutcome,
  type AssetReportResult,
  type FlagAssetNoteData,
  type NewUnitInput,
  type NoteFlagReason,
  type RemoveMyAssetNoteData,
  type ReportAssetProblemData,
  type ReportAssetProblemInput,
  type ReportAssetWorkingData,
  type ReportAssetWorkingInput,
  type RetractAssetEntryData,
  type StationBoardQueryData,
  type StationBoardQueryVars,
  type UnitBoardQueryData,
  type UnitBoardQueryVars,
  type UnitStatus,
} from "./fault.queries";
import { NoteDrafts, draftKey } from "./note-drafts";
import type { StationLineRef } from "./operator-contacts";
import {
  NEW_UNIT_KEY,
  PENDING_SEND_KEY,
  newClientKey,
  pendingAt,
  withPending,
  withoutPending,
  type PendingSend,
} from "./pending-send.util";
import {
  FAULT_TEXT,
  addNoteErrorText,
  classLabel,
  errorText,
  isBlankNote,
  openIssue,
  outcomeText,
  spokenUnit,
  type ResultContext,
} from "./status-labels.util";

/** The station the board is for: what the station page already read. */
export interface FaultStation {
  id: string;
  displayName: string;
  lines: ReadonlyArray<StationLineRef & { displayName: string }>;
}

/** What a "broken" carries beside the unit: the problem chosen, the plate number and a note. */
export interface ReportExtra {
  problem?: string;
  labelSeen?: string;
  note?: string;
}

/** One tap's send, built at the tap (its `clientKey` included) and kept as is for a retry. */
export type SendDraft = Omit<PendingSend, "stationId" | "tappedAt">;

/** What a unit's row (and the sheet showing it) says about the rider's latest action. */
export type RowState =
  | { kind: "signing-in" }
  | { kind: "sending"; action: "BROKEN" | "WORKS" | "UNDO" | "NOTE" }
  /** A server answer, worded; shown on the row, not only announced. `error`: the refusal. */
  | { kind: "message"; text: string; error?: AssetReportError }
  /** The send did not reach the server: "Not sent. Retry · Discard". Kept on the device. */
  | { kind: "not-sent"; pending: PendingSend }
  /** Sign-in ended without a user: "Try again", then "Copy link". */
  | { kind: "not-signed-in"; draft: SendDraft; note: string | null };

/** What a flag or **Remove my note** came to: `done` the server has it, `refused` it said why
 *  not, `failed` no answer came, so it can be tried again. */
export interface NoteActionAnswer {
  status: "done" | "refused" | "failed";
  text: string;
}

/** A team claim's note that went nowhere; the text itself is shown on the row. */
const NOTE_LEFT = `${FAULT_TEXT.changed} ${FAULT_TEXT.noteLeft}`;
/** How long a write may take before it counts as not sent (a dead link never answers). */
const SEND_TIMEOUT_MS = 20_000;
/** How long to wait for the session after the sign-in popup returned a user. */
const SIGN_IN_SETTLE_MS = 5_000;
/** The minute tick of every "x min ago". */
const TICK_MS = 60_000;

/** Resolves `true` once `read()` is true, or `false` after `timeoutMs`. */
function whenTrue(read: () => boolean, injector: Injector, timeoutMs: number): Promise<boolean> {
  if (untracked(read)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const ref = effect(
      () => {
        if (read() && !settled) {
          settled = true;
          clearTimeout(timer);
          queueMicrotask(() => ref.destroy());
          resolve(true);
        }
      },
      { injector, manualCleanup: true },
    );
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ref.destroy();
        resolve(false);
      }
    }, timeoutMs);
  });
}

/**
 * Sends still on their way, by `clientKey`, resolving to the server's answer or `null` for none.
 * Root-wide, as each page has its own service: a page opened while a send is out (History tapped
 * right after a vote, or Back) shows it as sending, not "Not sent".
 * shortcut: one browser tab. A second tab opened mid-send still says "Not sent" (its Retry reuses
 * the key, so nothing is doubled); share this through storage if that comes up.
 */
const SENDS_IN_FLIGHT = new InjectionToken<Map<string, Promise<AssetReportResult | null>>>(
  "asset-fault-sends-in-flight",
  { providedIn: "root", factory: () => new Map() },
);

/** A unit as anyone may see it: no side, no claim to undo or note, and both buttons tappable (the
 *  server answers a repeat with "You already reported this"). */
function withoutViewer(unit: UnitStatus): UnitStatus {
  return {
    ...unit,
    myLastEntry: null,
    viewerCanSayBroken: true,
    // False for everyone only when there is nothing to say "works" about.
    viewerCanSayWorks: unit.openIssues.length > 0 || unit.code === "TEAM_MAINTENANCE",
    openIssues: unit.openIssues.map((issue) => ({ ...issue, mySide: null, myLastEntry: null })),
    lastClosed: unit.lastClosed && { ...unit.lastClosed, myLastEntry: null },
  };
}

/**
 * The station equipment board and every write a rider makes on it (provided by
 * `StationEquipmentComponent`, so the rows and the report sheet share one board and one set of row
 * states).
 *
 * - The board is read in the browser only, with the viewer's token once signed in, and again after
 *   the rider's own action, on sign-in or sign-out, and when the tab becomes visible. When no token
 *   can be got it is read without one: the lift states are public. A write still needs the token.
 * - A write gets its `clientKey` at the tap. Signed out, `login()` runs inside the click (a popup
 *   needs the tap's activation), then the write waits for the session.
 * - Before a write goes out it is kept in `localStorage` for the signed-in account, one per unit. A
 *   send that gets no answer stays there as "Not sent. Retry · Discard"; nothing is ever resent by
 *   itself, and Retry reuses the same key, so a send that did land is not doubled.
 * - Numbers change only when the server answers: no optimistic tallies.
 */
@Injectable()
export class FaultActionsService {
  private readonly auth = inject(AuthService);
  private readonly client = inject(GraphQLClient);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly injector = inject(Injector);
  private readonly isBrowser = injectIsBrowser();
  private readonly inFlight = inject(SENDS_IN_FLIGHT);
  /** This page was left: a send still out is followed by whichever page restores it. */
  private destroyed = false;

  private readonly _source = signal<Signal<FaultStation | undefined> | null>(null);
  readonly station = computed(() => this._source()?.() ?? null);
  private readonly _unit = signal<Signal<string | undefined> | null>(null);
  /** The one unit the board is read for (the unit page), or `null` for the whole station. */
  readonly assetId = computed(() => this._unit()?.() ?? null);

  readonly board = graphqlResource<
    StationBoardQueryData | UnitBoardQueryData,
    StationBoardQueryVars | UnitBoardQueryVars
  >(
    () => {
      const station = this.station();
      if (!this.isBrowser || !station) return undefined;
      // Read again on sign-in or sign-out, so `mySide` and `viewerCanSay…` follow the viewer.
      void this.auth.user();
      const assetId = this.assetId();
      if (this._unit()) {
        return assetId ? { query: UNIT_BOARD_QUERY, variables: { assetId } } : undefined;
      }
      return { query: STATION_BOARD_QUERY, variables: { stationId: station.id } };
    },
    { authenticated: "when-possible" },
  );

  /** The board as last read for a viewer who has since signed out or switched account. The read
   *  keeps it on screen until the re-read lands (and through a failed one), so it is shown without
   *  that viewer's side, Undo and moderator rights. A re-read is always a new object. */
  private readonly _staleBoard = signal<StationBoardQueryData | undefined>(undefined);
  private readonly isStale = computed(() => {
    const data = this.board.data();
    return data !== undefined && data === this._staleBoard();
  });

  readonly units = computed(() => {
    const units = this.board.data()?.unitBoard ?? null;
    return units && this.isStale() ? units.map(withoutViewer) : units;
  });
  readonly rules = computed(() => this.board.data()?.assetRules ?? null);
  readonly classes = computed(() => this.board.data()?.assetClasses ?? []);
  /** The account the backend refused a moderator action, and what to say about it. */
  private readonly _refused = signal<{ viewer: string | null; text: string } | null>(null);
  /** Why the moderator's controls went, for the account they were taken from. */
  readonly moderationRefusal = computed(() => {
    const refused = this._refused();
    return refused && refused.viewer === this.viewerKey() ? refused.text : "";
  });
  /** A moderator by this viewer's own board, and not refused since. */
  readonly isModerator = computed(
    () =>
      this.board.data()?.canModerateAssets === true &&
      !this.isStale() &&
      this._refused()?.viewer !== this.viewerKey(),
  );
  /** Riders may report and vote; moderators may also while reporting is paused. */
  readonly reportingOpen = computed(() => this.rules()?.enabled === true || this.isModerator());
  /** Notes can be written now: reporting and `ASSET_NOTES` are both on. */
  readonly notesOpen = computed(() => {
    const rules = this.rules();
    return rules?.enabled === true && rules.notesEnabled === true;
  });
  readonly noteMax = computed(() => this.rules()?.noteMaxLength ?? 0);
  /** Riders' notes may be on screen: `ASSET_NOTES` is on, also while reporting is paused, and the
   *  board was read for this viewer (an older one can hold a note only its viewer may read). */
  readonly notesShown = computed(() => this.rules()?.notesEnabled === true && !this.isStale());
  /** Whose view it is: what a component showed one account goes when this changes. */
  readonly viewerKey = computed(() => this.auth.user()?.uid ?? null);
  /** Typed notes of this account on this page. */
  readonly drafts = new NoteDrafts();
  /** The key of a note sent without an answer yet, by the claim it is for. */
  private readonly noteSends = new Map<string, { note: string; clientKey: string }>();

  private readonly _authKnown = signal(false);
  /** False until Firebase has restored or ruled out a session: the buttons wait for it, so a
   *  signed-in rider never gets a sign-in popup. */
  readonly authKnown = this._authKnown.asReadonly();
  readonly isSignedIn = computed(() => this.auth.isLoggedIn());

  private readonly _now = signal(Date.now());
  /** Epoch ms, ticking every minute in the browser. */
  readonly now = this._now.asReadonly();

  private readonly _rows = signal<ReadonlyMap<string, RowState>>(new Map());
  /** Every "Not sent" on screen, oldest tap first: rows, the unlisted unit, and units now gone. */
  readonly notSent = computed(() =>
    [...this._rows().values()]
      .flatMap((state) => (state.kind === "not-sent" ? [state.pending] : []))
      .sort((a, b) => a.tappedAt - b.tappedAt),
  );
  private readonly _acted = signal<ReadonlySet<string>>(new Set());
  /** Units the rider acted on in this page view: they never collapse until a reload. */
  readonly acted = this._acted.asReadonly();
  private readonly _gone = signal<{ stationId: string; unitKey: string } | null>(null);
  /** The unit a vote or Undo found no longer listed, until the next tap that sends. Its row goes
   *  with it, so the page has to say so (spec 9.4). */
  readonly gone = this._gone.asReadonly();

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => (this.destroyed = true));
    if (!this.isBrowser) return;
    void this.auth.whenReady.then(() => this._authKnown.set(true));
    const tick = setInterval(() => this._now.set(Date.now()), TICK_MS);
    const onVisible = (): void => {
      if (document.visibilityState === "visible" && this.station()) {
        this._now.set(Date.now());
        this.board.reload();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    destroyRef.onDestroy(() => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    });
    // The account's unsent taps at this station come back as "Not sent" after a reload, on rows
    // that never collapse (acceptance 14: visible until sent or discarded). A kept tap belongs to
    // the account that made it: another account (or none) never sees or sends it. Leaving an
    // account takes every row with it, answers included; signing in keeps what the signed-out
    // rider's taps left.
    let shownFor: string | null = null;
    effect(() => {
      const uid = this.auth.user()?.uid ?? null;
      const station = this.station();
      if (shownFor !== null && shownFor !== uid) {
        untracked(() => {
          this._staleBoard.set(this.board.data());
          this._rows.set(new Map());
          this._gone.set(null);
          this._refused.set(null);
          this.drafts.clearAll();
          this.noteSends.clear();
        });
      }
      shownFor = uid;
      if (!uid || !station) return;
      const kept = pendingAt(readStorageItem("local", PENDING_SEND_KEY), uid, station.id);
      untracked(() => kept.forEach((pending) => this.restore(uid, pending)));
    });
  }

  /** A kept tap back on screen: still sending while this tab's request is out, else "Not sent". */
  private restore(uid: string, pending: PendingSend): void {
    if (this._rows().has(pending.unitKey)) return;
    this.markActed(pending.unitKey);
    const answer = this.inFlight.get(pending.input.clientKey);
    if (!answer) {
      this.setRow(pending.unitKey, { kind: "not-sent", pending });
      return;
    }
    this.setRow(pending.unitKey, { kind: "sending", action: pending.kind });
    // This page may have read the board before the server had the send: read it again either way
    // (`follow` does after an answer).
    void this.follow(uid, pending, answer).then((result) => {
      if (!result && !this.destroyed) this.board.reload();
    });
  }

  /**
   * Called once by the component that provides this service. Nothing is read, and no kept tap comes
   * back, while `station` is `undefined`. With `assetId` (the unit page) the board holds that unit
   * only, with its timeline; nothing is read while it is `undefined` (a unit not listed there).
   */
  bind(station: Signal<FaultStation | undefined>, assetId?: Signal<string | undefined>): void {
    this._source.set(station);
    this._unit.set(assetId ?? null);
  }

  rowState(unitKey: string): RowState | null {
    return this._rows().get(unitKey) ?? null;
  }

  unit(assetId: string): UnitStatus | null {
    return this.units()?.find((unit) => unit.asset.id === assetId) ?? null;
  }

  /** The note a tap sends from box `key`: none while notes are closed, when it is blank, or when
   *  the rider chose to send without it (the text stays in its box). */
  noteToSend(key: string, withNote = true): string | undefined {
    if (!this.notesOpen()) return undefined;
    if (!withNote) {
      this.drafts.settle(key);
      return undefined;
    }
    const note = this.drafts.text(key);
    return isBlankNote(note) ? undefined : note;
  }

  /** Nothing was sent: the claim could no longer take the typed note. Said on the row, unless a
   *  send there is still waiting, whose words and buttons stay. */
  sayNoteNotSent(unitKey: string): void {
    const kind = this.rowState(unitKey)?.kind;
    if (!kind || kind === "message") {
      this.setRow(unitKey, { kind: "message", text: NOTE_LEFT });
    }
  }

  /** The unit's last send was refused because a note of this account was hidden. */
  noteHeld(unitKey: string): boolean {
    const state = this.rowState(unitKey);
    return state?.kind === "message" && state.error === "NOTE_HELD";
  }

  /** "Report broken" or "Still broken" (with the open issue), built at the tap. */
  brokenDraft(unit: UnitStatus, extra: ReportExtra = {}): SendDraft {
    const issue = openIssue(unit);
    const input: ReportAssetProblemInput = {
      assetId: unit.asset.id,
      ...(issue ? { issueId: issue.id } : {}),
      ...(extra.problem ? { problem: extra.problem } : {}),
      ...(extra.labelSeen ? { labelSeen: extra.labelSeen } : {}),
      ...(extra.note ? { note: extra.note } : {}),
      clientKey: newClientKey(),
    };
    return this.draft("BROKEN", unit, input);
  }

  /** The backend refused a moderator action (blocked, or not a moderator any more): the controls
   *  go, whatever the next read says. `text` is said where no row says it. */
  refuseModerator(text = ""): void {
    this._refused.set({ viewer: this.viewerKey(), text });
  }

  /** "It works now", built at the tap. A moderator's carries `seen`, the `lastBrokenAt` on screen
   *  when the question was asked (spec 7.10), and nothing in its place: with no `seen` the server
   *  answers `CHANGED`, so an issue the question was not about is never closed. `note` is for a
   *  team-marked unit's box, which moderators alone read. */
  worksDraft(unit: UnitStatus, note?: string, seen?: string): SendDraft {
    const issue = openIssue(unit);
    const input: ReportAssetWorkingInput = {
      assetId: unit.asset.id,
      ...(issue ? { issueId: issue.id } : {}),
      ...(issue && seen && this.isModerator() ? { seenLastBrokenAt: seen } : {}),
      ...(note ? { note } : {}),
      clientKey: newClientKey(),
    };
    return this.draft("WORKS", unit, input);
  }

  /** A unit that is not listed, reported broken. */
  newUnitDraft(newUnit: NewUnitInput, extra: ReportExtra): SendDraft {
    return {
      kind: "BROKEN",
      unitKey: NEW_UNIT_KEY,
      unitText: `new ${classLabel(newUnit.kind).toLowerCase()}`,
      assetType: newUnit.kind,
      input: {
        newUnit,
        ...(extra.problem ? { problem: extra.problem } : {}),
        ...(extra.labelSeen ? { labelSeen: extra.labelSeen } : {}),
        ...(extra.note ? { note: extra.note } : {}),
        clientKey: newClientKey(),
      },
    };
  }

  private draft(
    kind: "BROKEN" | "WORKS",
    unit: UnitStatus,
    input: ReportAssetProblemInput | ReportAssetWorkingInput,
  ): SendDraft {
    return {
      kind,
      unitKey: unit.asset.id,
      unitText: spokenUnit(unit.asset),
      assetType: unit.asset.assetType,
      input,
    };
  }

  /**
   * Signs a signed-out rider in. Call it from the click handler before any `await`: `login()`
   * opens a popup, which needs the tap's activation. `false` when sign-in ended without a user.
   */
  async ensureSignedIn(unitKey: string): Promise<boolean> {
    if (this.auth.isLoggedIn()) return true;
    const login = this.auth.login();
    this.setRow(unitKey, { kind: "signing-in" });
    const user = await login;
    const signedIn =
      user !== undefined &&
      (await whenTrue(() => this.auth.isLoggedIn(), this.injector, SIGN_IN_SETTLE_MS));
    if (signedIn) this.clearRow(unitKey);
    return signedIn;
  }

  /** Sign-in ended without a user before a send that needed it: "Try again" and "Copy link". */
  notSignedIn(draft: SendDraft): void {
    this.setRow(draft.unitKey, { kind: "not-signed-in", draft, note: null });
  }

  /**
   * Sends one tap. Resolves to the server's answer (already worded on the row), or `null` when it
   * was not sent (not signed in, or no answer: the row then offers Retry and Discard) or when this
   * page was left before the answer.
   */
  async send(draft: SendDraft, tappedAt = Date.now()): Promise<AssetReportResult | null> {
    const station = this.station();
    if (!station) return null;
    this.markActed(draft.unitKey);
    this._gone.set(null);
    if (!(await this.ensureSignedIn(draft.unitKey))) {
      this.notSignedIn(draft);
      return null;
    }
    const uid = this.auth.user()?.uid ?? null;
    const pending: PendingSend = { ...draft, stationId: station.id, tappedAt };
    // shortcut: without a Firebase uid (the e2e auth override) nothing is kept across a reload.
    if (uid) this.writePending((raw) => withPending(raw, uid, pending));
    this.setRow(draft.unitKey, { kind: "sending", action: draft.kind });
    return this.follow(uid, pending, this.deliver(uid, pending));
  }

  /**
   * The write, seen to its end even after the page that made it is gone: the kept tap is dropped
   * once the server answers. `null` when it got no answer.
   */
  private deliver(uid: string | null, pending: PendingSend): Promise<AssetReportResult | null> {
    const key = pending.input.clientKey;
    const answer = this.write(pending)
      .then(
        (result) => {
          if (uid) {
            this.writePending((raw) =>
              withoutPending(raw, uid, pending.stationId, pending.unitKey),
            );
          }
          return result;
        },
        (err: unknown) => {
          this.report(err);
          return null;
        },
      )
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, answer);
    return answer;
  }

  /**
   * Words a send's answer on this page's row and reads the board again: the page that sent it, or
   * one that restored the tap while it was out. `null` when there is no answer, or this page or
   * the account (`uid`) was left meanwhile.
   */
  private async follow(
    uid: string | null,
    pending: PendingSend,
    answer: Promise<AssetReportResult | null>,
  ): Promise<AssetReportResult | null> {
    const result = await answer;
    // Worded from a fresh read: a repeat with the age of the claim it repeats, which a board read
    // before that claim (a stale page) does not hold; a refused note by whether notes are still on;
    // a moderator's by whether they still are one, and "This changed" over what changed (7.10).
    const readFirst =
      !!result &&
      (result.outcome === "ALREADY_SENT" ||
        result.error === "NOTE_REJECTED" ||
        (this.isModerator() && (!result.error || result.error === "CHANGED")));
    if (readFirst && !this.destroyed) await this.refresh();
    if (this.destroyed) return null;
    const { unitKey } = pending;
    // The answer belongs to the account that tapped: whoever looks now sees none of it, and a
    // "Not sent" stays kept for its owner (spec 9.3). Checked after the last wait before wording.
    // Its rows went with the account; a row on the unit now is the next viewer's own.
    if (this.leftAccount(uid)) return null;
    if (!result) {
      this.setRow(unitKey, { kind: "not-sent", pending });
      return null;
    }
    if (result.error === "UNIT_GONE") this._gone.set({ stationId: pending.stationId, unitKey });
    if (result.error === "BLOCKED") this.refuseModerator();
    const earlierAt = this.unit(unitKey)?.myLastEntry?.at ?? null;
    this.setRow(unitKey, {
      kind: "message",
      text: this.resultText(pending, result, earlierAt),
      ...(result.error ? { error: result.error } : {}),
    });
    if (!readFirst) await this.refresh();
    if (this.destroyed || this.leftAccount(uid)) return null;
    this.keepNote(pending, result);
    return result;
  }

  /**
   * What becomes of a report's note. Saved with the claim: its box is emptied. Not saved (a refusal,
   * or a repeat the server ignored): it is kept where it can still be sent, in the box it was typed
   * in, or as a note to add to the claim the rider already has.
   */
  private keepNote(pending: PendingSend, result: AssetReportResult): void {
    const note = pending.input.note;
    if (!note) return;
    const { unitKey } = pending;
    const team = pending.kind === "WORKS";
    const typedIn = draftKey(team ? "team" : "report", unitKey);
    const repeat = result.outcome === "ALREADY_SENT";
    if (result.outcome && !repeat) {
      this.drafts.clear(typedIn);
      return;
    }
    // A repeat saved nothing, and an issue opened meanwhile takes the report form away: either way
    // the note can only be added to a claim now.
    const unit = this.unit(unitKey);
    const move = unitKey !== NEW_UNIT_KEY && (repeat || (!team && !!unit && !!openIssue(unit)));
    const text = this.drafts.text(typedIn) || note;
    if (move) this.drafts.clear(typedIn);
    this.drafts.keep(move ? draftKey(team ? "add-team" : "add", unitKey) : typedIn, text);
  }

  /** Whether the account that made a tap (`uid`) has signed out or been switched since. */
  private leftAccount(uid: string | null): boolean {
    return (this.auth.user()?.uid ?? null) !== uid;
  }

  /** Retry of a kept send: the same input and key. The caller asks its question first. */
  retry(pending: PendingSend): Promise<AssetReportResult | null> {
    const { kind, unitKey, unitText, assetType, input } = pending;
    return this.send({ kind, unitKey, unitText, assetType, input }, pending.tappedAt);
  }

  /** Drops a kept send for good. */
  discard(pending: PendingSend): void {
    const uid = this.auth.user()?.uid;
    if (uid) {
      this.writePending((raw) => withoutPending(raw, uid, pending.stationId, pending.unitKey));
    }
    this.clearRow(pending.unitKey);
  }

  /** Undo of the viewer's own entry, within the undo window. `unitKey` names the row it shows on. */
  async undo(unitKey: string, entryId: string): Promise<boolean> {
    const key = unitKey;
    const uid = this.auth.user()?.uid ?? null;
    const stationId = this.station()?.id ?? "";
    this.markActed(key);
    this._gone.set(null);
    this.setRow(key, { kind: "sending", action: "UNDO" });
    try {
      const { retractAssetEntry: result } = await this.client.request<RetractAssetEntryData>(
        RETRACT_ASSET_ENTRY_MUTATION,
        { entryId },
        undefined,
        { quiet: true, timeout: SEND_TIMEOUT_MS },
      );
      // As with a send: the answer is only for the account that tapped.
      if (this.leftAccount(uid)) return false;
      if (result.error === "UNIT_GONE") this._gone.set({ stationId, unitKey });
      this.setRow(key, {
        kind: "message",
        text: result.error ? this.errorText(result) : FAULT_TEXT.undone,
      });
      await this.refresh();
      return !result.error;
    } catch (err) {
      if (!this.leftAccount(uid)) {
        this.setRow(key, { kind: "message", text: FAULT_TEXT.notUndone });
      }
      this.report(err);
      return false;
    }
  }

  /**
   * A note added to the viewer's own claim (`addMyAssetNote`), answered on the unit's row. `team`:
   * a team mark's "works", read by moderators only. `true` once the server has it; otherwise the
   * text stays in its draft.
   */
  async addNote(unitKey: string, entryId: string, note: string, team: boolean): Promise<boolean> {
    const uid = this.auth.user()?.uid ?? null;
    const stationId = this.station()?.id ?? "";
    const key = draftKey(team ? "add-team" : "add", unitKey);
    const last = this.noteSends.get(entryId);
    // The same words again after no answer keep their key, so a note that did land is not doubled.
    const clientKey = last?.note === note ? last.clientKey : newClientKey();
    this.noteSends.set(entryId, { note, clientKey });
    this.markActed(unitKey);
    this._gone.set(null);
    this.setRow(unitKey, { kind: "sending", action: "NOTE" });
    let result: AssetReportResult;
    try {
      ({ addMyAssetNote: result } = await this.client.request<AddMyAssetNoteData>(
        ADD_MY_ASSET_NOTE_MUTATION,
        { entryId, note, clientKey },
        undefined,
        { quiet: true, timeout: SEND_TIMEOUT_MS },
      ));
    } catch (err) {
      if (!this.leftAccount(uid)) {
        this.drafts.keep(key, this.drafts.text(key) || note);
        this.setRow(unitKey, { kind: "message", text: FAULT_TEXT.noteNotSent });
      }
      this.report(err);
      return false;
    }
    // A refused note is worded by whether notes are still on.
    if (result.error === "NOTE_REJECTED") await this.refresh();
    if (this.leftAccount(uid)) return false;
    this.noteSends.delete(entryId);
    if (result.error === "UNIT_GONE") this._gone.set({ stationId, unitKey });
    const saved = result.outcome === "RECORDED" || result.outcome === "SENT_TO_MODERATORS";
    this.setRow(unitKey, {
      kind: "message",
      text: this.noteResultText(result),
      ...(result.error ? { error: result.error } : {}),
    });
    if (result.error !== "NOTE_REJECTED") await this.refresh();
    if (this.leftAccount(uid)) return false;
    if (saved) this.drafts.clear(key);
    else this.drafts.keep(key, this.drafts.text(key) || note);
    return saved;
  }

  /** Flags another rider's note, also while reporting is paused. It can hide the note at once. */
  flagNote(entryId: string, reason: NoteFlagReason): Promise<NoteActionAnswer | null> {
    return this.noteAction(
      this.client
        .request<FlagAssetNoteData>(FLAG_ASSET_NOTE_MUTATION, { entryId, reason }, undefined, {
          quiet: true,
          timeout: SEND_TIMEOUT_MS,
        })
        .then((data) => data.flagAssetNote),
      { RECORDED: FAULT_TEXT.flagSent, ALREADY_SENT: FAULT_TEXT.flaggedAlready },
      FAULT_TEXT.flagNotSent,
    );
  }

  /** **Remove my note**, also while reporting is paused or the account is blocked; for good. */
  removeNote(entryId: string): Promise<NoteActionAnswer | null> {
    return this.noteAction(
      this.client
        .request<RemoveMyAssetNoteData>(REMOVE_MY_ASSET_NOTE_MUTATION, { entryId }, undefined, {
          quiet: true,
          timeout: SEND_TIMEOUT_MS,
        })
        .then((data) => data.removeMyAssetNote),
      { RECORDED: FAULT_TEXT.noteRemoved },
      FAULT_TEXT.noteNotRemoved,
    );
  }

  /** `done` words the outcomes that count as done. `null` when this page, or the account that
   *  tapped, was left before the answer. */
  private async noteAction(
    sent: Promise<AssetReportResult>,
    done: Partial<Record<AssetReportOutcome, string>>,
    failed: string,
  ): Promise<NoteActionAnswer | null> {
    const uid = this.auth.user()?.uid ?? null;
    let result: AssetReportResult;
    try {
      result = await sent;
    } catch (err) {
      this.report(err);
      return this.destroyed || this.leftAccount(uid) ? null : { status: "failed", text: failed };
    }
    if (this.destroyed || this.leftAccount(uid)) return null;
    // Not waited for: the note says what was done meanwhile.
    void this.refresh();
    if (result.error) return { status: "refused", text: this.errorText(result) };
    const text = result.outcome && done[result.outcome];
    return text ? { status: "done", text } : { status: "refused", text: FAULT_TEXT.changed };
  }

  private noteResultText(result: AssetReportResult): string {
    if (result.error) return addNoteErrorText(result.error, this.errorContext());
    switch (result.outcome) {
      case "RECORDED":
        return FAULT_TEXT.noteAdded;
      case "SENT_TO_MODERATORS":
        return FAULT_TEXT.noteToModerators;
      case "ALREADY_SENT":
        return FAULT_TEXT.noteHasOne;
      default:
        return FAULT_TEXT.changed;
    }
  }

  /** Copies the page's link for a rider whose in-app browser cannot sign in. */
  async copyLink(unitKey: string): Promise<void> {
    const state = this.rowState(unitKey);
    if (state?.kind !== "not-signed-in") return;
    let note: string = FAULT_TEXT.linkCopied;
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      // Some in-app browsers refuse the clipboard; the rider is told where to copy it instead.
      note = FAULT_TEXT.linkNotCopied;
    }
    this.setRow(unitKey, { ...state, note });
  }

  clearRow(unitKey: string): void {
    this._rows.update((rows) => {
      const next = new Map(rows);
      next.delete(unitKey);
      return next;
    });
  }

  /** Reads the board again and resolves once the answer has landed. */
  async refresh(): Promise<void> {
    const settled = (): Promise<boolean> =>
      whenTrue(() => !this.board.isFetching(), this.injector, SEND_TIMEOUT_MS);
    // `reload()` is ignored while a new request is loading: the sign-in re-read went out before
    // this write, so its answer may not hold it. Let that one land, then read again.
    if (!this.board.reload()) {
      await settled();
      this.board.reload();
    }
    await settled();
  }

  private async write(draft: SendDraft): Promise<AssetReportResult> {
    const options = { quiet: true, timeout: SEND_TIMEOUT_MS };
    if (draft.kind === "WORKS") {
      const data = await this.client.request<ReportAssetWorkingData>(
        REPORT_ASSET_WORKING_MUTATION,
        { input: draft.input },
        undefined,
        options,
      );
      return data.reportAssetWorking;
    }
    const data = await this.client.request<ReportAssetProblemData>(
      REPORT_ASSET_PROBLEM_MUTATION,
      { input: draft.input },
      undefined,
      options,
    );
    return data.reportAssetProblem;
  }

  /** The row's words for a server answer (spec 9.3, and `joinedExisting` from the 1a-2 review). */
  private resultText(
    draft: SendDraft,
    result: AssetReportResult,
    earlierAt: string | null,
  ): string {
    // "Changed" to a team claim: its box is gone with the claim, so say the note did not go.
    const lost = result.error === "CHANGED" && draft.kind === "WORKS" && draft.input.note;
    if (result.error) return lost ? NOTE_LEFT : this.errorText(result);
    if (!result.outcome) return FAULT_TEXT.changed;
    // A moderator's claim on the open issue confirms it, or closes it, at once (spec 7.10).
    const onIssue = "issueId" in draft.input && draft.input.issueId !== undefined;
    if (result.outcome === "RECORDED" && onIssue && this.isModerator()) {
      if (draft.kind === "WORKS") return FAULT_TEXT.fixedChecked;
      if (result.joinedExisting) return FAULT_TEXT.confirmed;
    }
    if (result.outcome !== "RECORDED" || draft.kind === "WORKS") {
      return outcomeText(result.outcome, { earlierAt, now: Date.now(), rules: this.rules() });
    }
    if (onIssue && !result.joinedExisting) return FAULT_TEXT.issueHadClosed;
    if (onIssue) return FAULT_TEXT.counted;
    if (result.joinedExisting) return FAULT_TEXT.joinedAnother;
    const page = `Sent. Your report is on the ${this.station()?.displayName ?? "station"} page.`;
    return draft.unitKey === NEW_UNIT_KEY ? `${page} ${FAULT_TEXT.newUnitChecked}` : page;
  }

  private errorText(result: AssetReportResult): string {
    return errorText(result.error ?? "CHANGED", this.errorContext());
  }

  private errorContext(): ResultContext {
    return {
      earlierAt: null,
      now: Date.now(),
      rules: this.rules(),
      contactAddress: environment.assetFaults.contactAddress,
    };
  }

  private setRow(unitKey: string, state: RowState): void {
    this._rows.update((rows) => new Map(rows).set(unitKey, state));
  }

  private markActed(unitKey: string): void {
    if (!this._acted().has(unitKey)) this._acted.update((set) => new Set(set).add(unitKey));
  }

  private writePending(next: (raw: string | null) => string | null): void {
    const value = next(readStorageItem("local", PENDING_SEND_KEY));
    if (value === null) removeStorageItem("local", PENDING_SEND_KEY);
    else writeStorageItem("local", PENDING_SEND_KEY, value);
  }

  /** A dropped link or a refused GraphQL request (already sent to Sentry by the client) is the
   *  rider's "Not sent"; anything else is a bug and goes to the ErrorHandler too. */
  private report(err: unknown): void {
    if (!isRetryableSendFailure(err) && !(err instanceof GraphQLRequestError)) {
      this.errorHandler.handleError(err);
    }
  }
}
