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
  viewChild,
} from "@angular/core";

import { HlmButton } from "../../../ui/button/button";
import { FaultActionsService, type SendDraft } from "../data/fault-actions.service";
import type { AssetReportResult } from "../data/fault.queries";
import { FAULT_TEXT } from "../data/status-labels.util";

/** A "broken" kept for over an hour is asked about before it goes again (spec 9.3). */
const STALE_MS = 3_600_000;

/**
 * Where a send outside a unit row stands (a report of a unit that is not listed yet): "Sending",
 * the server's answer, "Not sent. Retry · Discard", or "Not sent: you are not signed in." with
 * **Try again** and **Copy link** (spec 7.3, 9.3). The status line exists before its text changes,
 * so every change is announced, and it stays on screen.
 */
@Component({
  selector: "app-send-status",
  imports: [HlmButton],
  template: `
    <div class="flex flex-col gap-2" data-testid="send-status">
      <p
        #line
        role="status"
        tabindex="-1"
        class="text-base outline-none"
        [class.sr-only]="!text()"
        data-testid="send-status-line"
      >
        {{ text() }}
      </p>
      @switch (state()?.kind) {
        @case ("not-sent") {
          @if (stale()) {
            <p class="text-base font-medium" data-testid="send-status-question">
              {{ fault.stillBrokenQuestion }}
            </p>
          }
          <div class="flex flex-wrap gap-3">
            <button
              hlmBtn
              size="xl"
              class="aria-disabled:opacity-50"
              [attr.aria-disabled]="retrying() || null"
              (click)="retry()"
              data-testid="send-status-retry"
            >
              {{ stale() ? "Yes, send it" : "Retry" }}<span class="sr-only">: {{ what() }}</span>
            </button>
            <button
              hlmBtn
              size="xl"
              variant="outline"
              (click)="discard()"
              data-testid="send-status-discard"
            >
              {{ stale() ? "No, discard it" : "Discard"
              }}<span class="sr-only">: {{ what() }}</span>
            </button>
          </div>
        }
        @case ("not-signed-in") {
          <button
            hlmBtn
            size="xl"
            class="self-start"
            (click)="tryAgain()"
            data-testid="send-status-try-again"
          >
            Try again
          </button>
          <p class="text-base">{{ fault.copyLinkHint }}</p>
          <button
            hlmBtn
            size="xl"
            variant="outline"
            class="self-start"
            (click)="actions.copyLink(unitKey())"
            data-testid="send-status-copy-link"
          >
            Copy link
          </button>
        }
      }
    </div>
  `,
})
export class SendStatusComponent {
  readonly unitKey = input.required<string>();
  /** The server answered a retried send: its answer and what was sent (for "Is it this one?"). */
  readonly sent = output<{ result: AssetReportResult; input: SendDraft["input"] }>();
  /** Dropped by its Discard: the host takes the focus the button had. */
  readonly discarded = output<void>();

  protected readonly actions = inject(FaultActionsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  /** The status line, which a host can focus when a form of its own goes. */
  readonly line = viewChild<ElementRef<HTMLElement>>("line");
  protected readonly fault = FAULT_TEXT;
  protected readonly retrying = signal(false);

  protected readonly state = computed(() => this.actions.rowState(this.unitKey()));
  protected readonly what = computed(() => {
    const state = this.state();
    return state?.kind === "not-sent" ? `your report of a ${state.pending.unitText}` : "";
  });
  protected readonly stale = computed(() => {
    const state = this.state();
    return state?.kind === "not-sent" && this.actions.now() - state.pending.tappedAt > STALE_MS;
  });
  protected readonly text = computed(() => {
    const state = this.state();
    switch (state?.kind) {
      case "signing-in":
        return "Signing in…";
      case "sending":
        return FAULT_TEXT.sending;
      case "message":
        return state.text;
      case "not-sent":
        return `Not sent: ${this.what()}.`;
      case "not-signed-in":
        return state.note ? `${FAULT_TEXT.notSignedIn} ${state.note}` : FAULT_TEXT.notSignedIn;
      default:
        return "";
    }
  });

  protected retry(): void {
    const state = this.state();
    if (state?.kind !== "not-sent" || this.retrying()) return;
    this.retrying.set(true);
    this.focusLine();
    const { input } = state.pending;
    void this.actions.retry(state.pending).then((result) => {
      this.retrying.set(false);
      this.emitSent(result, input);
    });
  }

  protected discard(): void {
    const state = this.state();
    if (state?.kind !== "not-sent") return;
    this.actions.discard(state.pending);
    this.discarded.emit();
  }

  protected tryAgain(): void {
    const state = this.state();
    if (state?.kind !== "not-signed-in") return;
    this.focusLine();
    const { input } = state.draft;
    void this.actions.send(state.draft).then((result) => this.emitSent(result, input));
  }

  /** Retry and Try again go as they are tapped: focus follows to the line that tells the rest. */
  private focusLine(): void {
    afterNextRender(() => this.line()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Not once this is gone (another step, or the sheet's twin of this block): that only warns. */
  private emitSent(result: AssetReportResult | null, input: SendDraft["input"]): void {
    if (result && !this.destroyRef.destroyed) this.sent.emit({ result, input });
  }
}
