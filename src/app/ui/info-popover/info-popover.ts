import { NgTemplateOutlet } from "@angular/common";
import {
  Component,
  DestroyRef,
  ElementRef,
  Injectable,
  TemplateRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { injectIsBrowser } from "../../core/composables/is-browser";

/** Optional deep link rendered at the bottom of the panel (e.g. "How this is counted"). */
export interface InfoPopoverLink {
  text: string;
  routerLink: string;
  fragment?: string;
}

/**
 * Grace window between the pointer leaving the host and the panel closing. Moving the cursor from
 * the trigger pill to the panel crosses a few pixels outside the host; without the delay the panel
 * would close before the link inside it could be clicked. Short enough that moving between pills
 * feels immediate — the one-panel-at-a-time registry, not this delay, is what stops overlap.
 */
const HOVER_CLOSE_DELAY_MS = 300;

/**
 * Smallest gap the panel keeps from any viewport edge before it is nudged back inside. Applies to
 * the measured correction only — the panel's own `max-w-[calc(100vw-2rem)]` (2rem = 32px at the
 * default text size; its `min-w-…` never exceeds it) already caps its width, so this is the
 * last-resort clamp for a panel whose *position*, not size, is off (a left-anchored panel near the
 * right edge, a right-anchored one near the left).
 */
const VIEWPORT_MARGIN_PX = 8;

/**
 * Room a flipped-above panel needs below the viewport top: its own height plus the trigger gap
 * twice — once between the panel and the top edge, once between the panel and the trigger. The gap
 * is the 6px `mt-1.5`, so this is 2×6.
 */
const FLIP_ABOVE_CLEARANCE_PX = 12;

/**
 * The slice of a popover the exclusivity registry needs: close at once, without stealing focus.
 * Structural so the registry does not depend on the component class.
 */
export interface ExclusivePopoverHandle {
  closeForExclusivity(): void;
}

/**
 * Only one popover panel is open at a time. Opening claims the slot and immediately closes
 * whichever instance held it; closing (or destroying) releases it. Root-provided so the state
 * lives in the injector — per TestBed, per SSR request — rather than in module scope, which the
 * non-isolated test runner and SSR would otherwise share.
 */
@Injectable({ providedIn: "root" })
export class InfoPopoverRegistry {
  private _active: ExclusivePopoverHandle | null = null;

  /** Makes `popover` the one open panel, closing the previous holder if there was one. */
  claim(popover: ExclusivePopoverHandle): void {
    if (this._active === popover) {
      return;
    }
    const previous = this._active;
    this._active = popover;
    previous?.closeForExclusivity();
  }

  /** Frees the slot; a no-op for an instance that no longer holds it. */
  release(popover: ExclusivePopoverHandle): void {
    if (this._active === popover) {
      this._active = null;
    }
  }
}

/**
 * Shared "what does this mean?" popover: an info trigger (the projected content, optionally led by
 * an "i" glyph) plus a non-modal panel holding one precise definition and an optional link to the
 * full method on `/methodology`.
 *
 * Extracted from the home status chip so every non-obvious number uses one implementation of the
 * parts that are easy to get subtly wrong: hover/focus on pointer devices, tap on touch,
 * Escape-to-close with focus return, outside-click close, and an SSR-safe panel id. Deliberately
 * not built on a portal/overlay library — an absolutely-positioned sibling is the established
 * pattern here and keeps server rendering trivial.
 *
 * Hover is tracked on the host, not on the trigger button, so the panel counts as still-hovered
 * (it is a DOM descendant of the host) and the reader can move the cursor onto it. Leaving the host
 * schedules a close after `HOVER_CLOSE_DELAY_MS`; re-entering cancels it, while Escape and an
 * outside click close immediately.
 *
 * Only one panel is open app-wide: every open claims `InfoPopoverRegistry`, which closes the
 * previous holder at once, so moving from pill A to pill B never leaves two panels on screen. The
 * panel's `absolute … z-50` stacking is what keeps A open (and the pills it overlaps closed) while
 * the cursor is over A's panel: hit-testing lands on the panel, so the overlapped pill's host never
 * receives `mouseenter`. z-50 is the app's overlay layer (above the page nav's z-[45] and the
 * sticky mobile action bar's z-30), so a panel is never painted under chrome.
 *
 * `align` is the consumer's chosen anchor and stays that; on top of it the panel is clamped into the
 * viewport once per open (see the constructor effect) — nudged horizontally by a margin and flipped
 * above the trigger when the bottom runs out. Nothing is observed or listened for: the page scrolls
 * normally and the next open re-measures.
 *
 * `showIcon: false` drops the "i" glyph for consumers whose projected content is already the
 * trigger (the home status chips). `showMethodologyLink: false` drops the link for chips whose
 * metric has no method page section, demoting the panel from a dialog to a plain tooltip.
 * `iconPosition: "end"` trails the glyph after the projected content instead of leading it (the ad
 * slot's "ADVERTISEMENT ⓘ" caption), and `triggerClasses` merges consumer classes onto the trigger
 * button — the ad slot uses it to pad the caption into a pill with a comfortable hover target.
 *
 * The trigger's 16px "i" glyph is too small a target on its own: a transparent 24px square centred
 * on the button (`before:size-6`) takes taps and clicks too (WCAG 2.5.8) without moving anything
 * around it.
 *
 * Capability is measured, not guessed: a `(hover: hover) and (pointer: fine)` device gets
 * hover/focus; anything else gets a tap toggle, and "no hover" is the default until the probe
 * runs so touch never inherits desktop-only behaviour.
 */
@Component({
  selector: "app-info-popover",
  imports: [NgTemplateOutlet, RouterLink],
  host: {
    class: "relative inline-flex",
    // Hydrates like any other component: no `ngSkipHydration`. That holds only while nothing is
    // PROJECTED into the panel, which renders inside `@if (_open())` and so never exists on the
    // server: projected nodes there have no DOM home, the hydration serializer throws NG0502
    // mid-stream and `@angular/ssr` masks it as a 22-byte `Internal server error.` after a 200.
    // Panel extras therefore come in through `extraTpl`, a template stamped only while open
    // (`status-info-chip.server.spec.ts` renders the case on the real server path).
    "(mouseenter)": "onHostEnter()",
    "(mouseleave)": "onHostLeave()",
    "(document:click)": "onDocumentClick($event)",
    "(document:keydown.escape)": "onEscape()",
  },
  template: `
    @if (triggerTpl(); as tpl) {
      <!-- focusin/focusout BUBBLE (unlike focus/blur), so the wrapper can delegate focus from the
           consumer's control inside it. The control IS the trigger and owns its semantics. -->
      <span
        class="inline-flex"
        (focusin)="onFocus()"
        (focusout)="onBlur($event)"
        (click)="onClick()"
      >
        <ng-container [ngTemplateOutlet]="tpl" />
      </span>
    } @else {
      <button
        #trigger
        type="button"
        class="focus-visible:ring-ring relative inline-flex cursor-help items-center gap-1 rounded-full outline-none focus-visible:ring-3 before:absolute before:top-1/2 before:left-1/2 before:size-6 before:-translate-x-1/2 before:-translate-y-1/2"
        [class]="triggerClasses()"
        [attr.aria-label]="ariaLabel() ?? 'What is ' + label() + '?'"
        [attr.aria-describedby]="_descriptionId()"
        [attr.aria-expanded]="_open()"
        [attr.aria-controls]="_panelId() || null"
        (focus)="onFocus()"
        (blur)="onBlur($event)"
        (click)="onClick()"
      >
        @if (showIcon() && iconPosition() === "start") {
          <span [class]="glyphClasses" aria-hidden="true">i</span>
        }
        <ng-content />
        @if (showIcon() && iconPosition() === "end") {
          <span [class]="glyphClasses" aria-hidden="true">i</span>
        }
      </button>
      <!-- The definition as the trigger's description, there while the panel is closed too: a
           screen reader hears it on focus without opening anything. -->
      <span hidden [attr.id]="_descriptionId()">{{ content() }}</span>
    }
    @if (_open()) {
      <div
        #panel
        [id]="_panelId()"
        class="bg-popover text-popover-foreground border-border absolute z-50 min-w-[min(14rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] rounded-lg border p-3 text-left text-xs font-normal whitespace-normal shadow-md"
        [class]="_panelClasses()"
        [style]="_shiftStyles()"
        [attr.data-testid]="testId()"
        [attr.role]="hasLink() ? 'dialog' : 'tooltip'"
        [attr.aria-label]="label()"
        [attr.tabindex]="hasLink() ? -1 : null"
      >
        <p class="font-semibold">{{ label() }}</p>
        <p class="text-muted-foreground mt-1">{{ content() }}</p>
        <ng-container [ngTemplateOutlet]="extraTpl()" />
        @if (hasLink() && link(); as l) {
          <a
            class="text-primary mt-2 inline-block underline-offset-4 hover:underline"
            [routerLink]="l.routerLink"
            [fragment]="l.fragment"
          >
            {{ l.text }}
          </a>
        }
      </div>
    }
  `,
})
export class InfoPopover {
  /** Heading of the panel, e.g. "Reliability"; the button is named "What is <label>?" from it. */
  readonly label = input.required<string>();
  /**
   * The info button's accessible name when "What is <label>?" does not fit, e.g. a ⓘ beside a
   * disclaimer. Either way the definition (`content`) is the button's description.
   */
  readonly ariaLabel = input<string | null>(null);
  /** Already-rendered definition text — one precise paragraph; longer copy belongs on /methodology. */
  readonly content = input.required<string>();
  /** Optional "read the full method" link, rendered as the last block of the panel. */
  readonly link = input<InfoPopoverLink | null>(null);
  /**
   * Which edge the panel hugs: "end" in right-hand table cells so it cannot spill off-screen;
   * "center" for a trigger that sits in the middle of a narrow, already-clipped ancestor (e.g. the
   * ad slot's overflow-hidden block), where either edge would cut the panel off.
   */
  readonly align = input<"start" | "end" | "center">("start");
  /** `data-testid` of the panel — consumers needing back-compat pass their own id. */
  readonly testId = input("info-popover-panel");
  /**
   * Pass a template containing the trigger control (e.g. an icon button) to use the CONSUMER'S
   * control as the trigger: in this mode the component renders no button of its own, so an
   * interactive control is never nested inside another button (invalid HTML), and it draws no "i"
   * glyph (`triggerClasses` does not apply). The panel, hover/tap behaviour, exclusivity registry,
   * Escape and outside-click are all unchanged.
   */
  readonly triggerTpl = input<TemplateRef<unknown> | null>(null);
  /**
   * Extra panel blocks under the definition (e.g. the home status chip's window, breakdown and
   * legend). A template, never projected content: the panel exists only while open, so projected
   * extras would have no DOM home on the server and break hydration (see the host comment).
   */
  readonly extraTpl = input<TemplateRef<unknown> | null>(null);
  /** Whether an "i" glyph is rendered at all; false when the projected content is the trigger. */
  readonly showIcon = input(true);
  /** Whether the panel renders the "How this is counted" link; without it the panel is a tooltip. */
  readonly showMethodologyLink = input(true);
  /**
   * Which side of the projected content the glyph sits on: `"start"` (default) leads the trigger,
   * `"end"` trails it — a caption that reads "ADVERTISEMENT ⓘ" rather than "ⓘ ADVERTISEMENT". The
   * glyph is one of two branches around the projection slot, so the DOM order (and not just the
   * painted order) matches what is read.
   */
  readonly iconPosition = input<"start" | "end">("start");
  /**
   * Extra Tailwind classes merged onto the trigger `<button>` after its base classes — e.g. the
   * padding that turns a bare micro-caption into a comfortable hover pill. Merged, not replacing, so
   * the interaction contract (`cursor-help`, the focus ring, `rounded-full`) is never lost.
   */
  readonly triggerClasses = input<string>("");

  /** A panel is a dialog only when it actually carries the methodology link. */
  protected readonly hasLink = computed(() => this.showMethodologyLink() && this.link() !== null);
  /** Horizontal anchoring of the panel against its trigger; see `align`. */
  protected readonly alignClasses = computed(() => {
    switch (this.align()) {
      case "end":
        return "right-0";
      case "center":
        return "left-1/2 -translate-x-1/2";
      default:
        return "left-0";
    }
  });

  /**
   * The "i" glyph badge, bound on both placement branches so the leading and trailing glyph can
   * never drift apart visually. One string, two render sites — the node itself is not duplicated.
   */
  protected readonly glyphClasses =
    "border-border bg-muted text-muted-foreground flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px] leading-none font-semibold";

  protected readonly _open = signal(false);
  /** Measured client-side; defaults to "no hover" (tap toggle) until resolved, the safe default. */
  protected readonly _hoverCapable = signal(false);
  /**
   * Starts empty so the server-rendered markup (no id, no `aria-controls`) and the first client
   * render agree; it is filled in `afterNextRender`, which runs after hydration. The panel is only
   * ever rendered after an interaction, so it always has its id by the time it exists.
   */
  protected readonly _panelId = signal("");
  /** The hidden definition's id, empty until `_panelId` is (so server and first client render agree). */
  protected readonly _descriptionId = computed(() =>
    this._panelId() ? `${this._panelId()}-description` : null,
  );
  /**
   * Horizontal correction in px written by the measure-on-open effect below: `0` when the panel
   * already fits, positive means "move right", negative "move left". Kept align-independent; the
   * side the margin is written on is what turns this into a physical direction.
   */
  protected readonly _shiftPx = signal(0);
  /** True when the panel is rendered above its trigger because there is no room below it. */
  protected readonly _flipAbove = signal(false);
  /**
   * The correction as a style map, composed with — never replacing — the `align` classes.
   *
   * Margins, not `transform`: `align="center"` already owns `-translate-x-1/2`, and a transform here
   * would stack onto (or fight) it, while a margin is inert for the other two alignments because
   * only one side is ever written. The side follows `align` so the nudge reads as pulling the panel
   * inward: a panel anchored on its right edge is corrected on `margin-right`, everything else on
   * `margin-left`.
   */
  protected readonly _shiftStyles = computed((): Record<string, string> => {
    const shift = this._shiftPx();
    if (shift === 0) {
      return {};
    }
    return this.align() === "end"
      ? { "margin-right": `${-shift}px` }
      : { "margin-left": `${shift}px` };
  });
  /**
   * The panel's full class list: the consumer's `align` anchor plus the vertical placement for this
   * open. One string rather than `[class.top-full]`-style bindings on purpose — Angular's
   * class-binding name grammar stops at the first dot, so `[class.mt-1.5]` binds the class `mt-1`,
   * silently dropping the fractional gap. Inside a string value the token `mt-1.5` survives intact.
   */
  protected readonly _panelClasses = computed(
    () => `${this.alignClasses()} ${this._flipAbove() ? "bottom-full mb-1.5" : "top-full mt-1.5"}`,
  );

  private readonly _isBrowser = injectIsBrowser();
  /** True only during the synchronous `focus()` Escape performs while restoring focus, so the
   * restore does not immediately re-open the panel it just closed. */
  private _restoringFocus = false;

  private readonly _host = inject(ElementRef<HTMLElement>);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _registry = inject(InfoPopoverRegistry);
  private readonly _trigger = viewChild<ElementRef<HTMLButtonElement>>("trigger");
  /** The open panel, read only so the measure-on-open effect below can run when it appears. */
  private readonly _panel = viewChild<ElementRef<HTMLElement>>("panel");
  /** Pending delayed close from a host `mouseleave`; null when no close is scheduled. */
  private _closeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this._destroyRef.onDestroy(() => {
      this._cancelPendingClose();
      this._registry.release(this);
    });

    // Viewport collision handling, measured once per open. An absolutely-positioned panel with a
    // static `left-0`/`right-0`/`left-1/2` anchor has no idea where the viewport ends, so a panel
    // near the right edge runs past it — where `html, body { overflow-x: clip }` silently cuts it
    // off. This pass reads the panel's natural rect the moment it exists and writes a corrective
    // margin (see `_shiftStyles`) plus a flip-above flag.
    effect(() => {
      // Effects never run on the server, but the guard keeps that explicit and future-proof.
      if (!this._isBrowser) {
        return;
      }
      const open = this._open();
      const panel = this._panel();
      if (!open || !panel) {
        // Every close (and the initial closed render) clears the correction, so a reopen measures
        // the natural position again instead of inheriting the previous nudge.
        this._shiftPx.set(0);
        this._flipAbove.set(false);
        return;
      }

      // 🔴 Measured ONCE, on the panel's unshifted geometry. This effect intentionally does NOT read
      // `_shiftPx()` / `_flipAbove()`: reading them back would re-run the effect after the fix is
      // applied, measure the already-corrected rect, compute a zero shift, and snap the panel back —
      // an endless ping-pong. Write-only, read once. (`_panel()` is read, which is exactly what
      // re-runs this effect once when the node appears.)
      const rect = panel.nativeElement.getBoundingClientRect();
      const maxRight = window.innerWidth - VIEWPORT_MARGIN_PX;
      const maxBottom = window.innerHeight - VIEWPORT_MARGIN_PX;

      let shift = 0;
      if (rect.right > maxRight) {
        shift -= rect.right - maxRight;
      }
      // The right-edge clamp may have pushed the left edge past the opposite margin; pull it back.
      // This can only shrink an existing correction, never grow it into another overflow.
      if (rect.left + shift < VIEWPORT_MARGIN_PX) {
        shift += VIEWPORT_MARGIN_PX - (rect.left + shift);
      }
      this._shiftPx.set(Math.round(shift));

      // Below is the default. Flip above only when the panel actually overhangs the bottom AND a
      // full flipped panel fits above the trigger (its own height plus both gaps). If neither side
      // fits, stay below and let the page scroll — flipping a tall panel above would only hide its
      // top under the nav instead of fixing anything.
      this._flipAbove.set(
        rect.bottom > maxBottom &&
          rect.top - rect.height - FLIP_ABOVE_CLEARANCE_PX >= VIEWPORT_MARGIN_PX,
      );
    });

    if (!this._isBrowser) {
      return;
    }
    afterNextRender(() => {
      this._panelId.set(`info-popover-panel-${nextInfoPopoverId++}`);
      // Some DOM environments (test jsdom) ship no matchMedia — treat that as "no hover".
      if (typeof window.matchMedia === "function") {
        this._hoverCapable.set(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
      }
    });
  }

  protected onHostEnter(): void {
    if (this._hoverCapable()) {
      this._setOpen(true);
    }
  }

  /** Deferred so the pointer can cross the gap between the trigger and the panel; any re-entry,
   * Escape, outside click or destroy cancels the pending close. */
  protected onHostLeave(): void {
    if (!this._hoverCapable()) {
      return;
    }
    this._cancelPendingClose();
    this._closeTimer = setTimeout(() => {
      this._closeTimer = null;
      this._setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }

  /** Focus/blur only drive the popover where hover does: on touch, focus() fires before click()
   * and would otherwise fight the tap toggle. */
  protected onFocus(): void {
    if (this._hoverCapable() && !this._restoringFocus) {
      this._setOpen(true);
    }
  }

  protected onBlur(event: FocusEvent): void {
    if (!this._hoverCapable()) {
      return;
    }
    // Moving focus into the panel (e.g. onto the link) is not leaving — the reader is using the
    // panel, so it stays open until focus leaves the whole component or they press Escape.
    const next = event.relatedTarget;
    if (next instanceof Node && this._host.nativeElement.contains(next)) {
      return;
    }
    this._setOpen(false);
  }

  protected onClick(): void {
    if (this._hoverCapable()) {
      // The pointer already opened it; a click must not close a panel the cursor still hovers.
      // Opening from closed still matters for keyboard activation after Escape.
      this._setOpen(true);
      return;
    }
    this._setOpen(!this._open());
  }

  protected onDocumentClick(event: Event): void {
    if (!this._open()) {
      return;
    }
    const target = event.target;
    if (target instanceof Node && this._host.nativeElement.contains(target)) {
      return;
    }
    this._setOpen(false);
  }

  protected onEscape(): void {
    this._cancelPendingClose();
    if (!this._open()) {
      return;
    }
    this._setOpen(false);
    this._restoringFocus = true;
    // In triggerTpl mode there is no `#trigger`, so this no-ops: the consumer's control keeps focus,
    // and the panel is tooltip-mode (nothing focusable inside) so there is nothing to restore.
    this._trigger()?.nativeElement.focus();
    this._restoringFocus = false;
  }

  /** Called by the registry when another popover opens: close at once, cancel any pending close,
   * and leave focus alone — only Escape returns focus to the trigger. */
  closeForExclusivity(): void {
    this._setOpen(false);
  }

  /** The single open/close funnel: the panel signal and the registry slot always move together,
   * so no path can leave a closed popover holding the slot or an open one unclaimed. */
  private _setOpen(open: boolean): void {
    this._cancelPendingClose();
    if (open) {
      this._registry.claim(this);
    } else {
      this._registry.release(this);
    }
    this._open.set(open);
  }

  private _cancelPendingClose(): void {
    if (this._closeTimer === null) {
      return;
    }
    clearTimeout(this._closeTimer);
    this._closeTimer = null;
  }
}

/** Module-level so every instance gets a stable, unique id without a private helper. */
let nextInfoPopoverId = 0;
