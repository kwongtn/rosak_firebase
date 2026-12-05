import { A11yModule } from "@angular/cdk/a11y";

import {
  Component,
  Directive,
  ElementRef,
  OnDestroy,
  computed,
  contentChild,
  effect,
  inject,
  input,
  model,
  signal,
} from "@angular/core";
import { injectIsBrowser } from "../../core/composables/is-browser";
import { HlmIconButton } from "../icon-button/icon-button";
import { ScrollLock } from "./scroll-lock";

let nextSheetTitleId = 0;

/**
 * The heading that names a sheet's dialog: put it on the `<h2>` inside `hlmSheetHeader`. The sheet
 * finds it (a content query, so it may sit inside an `@if`) and points `aria-labelledby` at it.
 */
@Directive({
  selector: "[hlmSheetTitle]",
  host: { "[id]": "id" },
})
export class HlmSheetTitle {
  readonly id = `hlm-sheet-title-${nextSheetTitleId++}`;
}

/**
 * What had focus when each open sheet opened, keyed by the sheet's host element. A sheet opened from
 * inside another (the report chooser handing over) reads the outer sheet's entry, so focus returns
 * to where the rider started rather than to a tile in the closed chooser. Browser-only.
 */
const openers = new WeakMap<Element, HTMLElement>();

/**
 * A slide-in panel, replacing ng-zorro's nz-drawer. Deliberately built directly on CDK's
 * focus-trap primitive rather than spartan-ng's Brain dialog/sheet: Brain's dialog machinery
 * is a deep, portal-based abstraction (see @spartan-ng/brain/dialog) that's overkill for the
 * one sheet this app needs right now — this covers the same real requirements (focus trap,
 * Escape-to-close, backdrop-click-to-close) with far less to get subtly wrong by hand.
 *
 * The backdrop/panel are only ever added to the DOM once `open()` has been true at least once
 * (see `_everOpened`) — not rendered-but-hidden from the moment the host mounts. A parent shell
 * like SpottingShellPage keeps this component alive for the whole /spotting session, so without
 * this guard, the panel would be created while `open()` is still `false` on every fresh mount
 * (e.g. navigating in from another top-level route); Angular applies the `[class]` binding a
 * tick after the element is first inserted, so there's a brief window where a freshly-created
 * panel has no transform class yet — visually "open" — before the closed class lands, and
 * because `transform` is transitioned, the browser animates that as a slide-out. Not rendering
 * the panel until it's actually opened removes the untransformed frame entirely.
 *
 * Once closed, the panel stays mounted (and slides out) but leaves nothing behind for the keyboard or
 * a screen reader: the focus trap is switched off, which takes its two anchors out of the tab order,
 * and the panel is `inert`. A closed sheet with the trap still on left a keyboard trap right after
 * its opener (Tab landed on an anchor, which sent focus into the hidden panel), and its content stayed
 * in the accessibility tree.
 *
 * While open, the panel is a modal dialog (audit F029): `role="dialog"`, `aria-modal`, named by the
 * `hlmSheetTitle` heading, with a Close button over the header's top-right corner. The button comes
 * last in the DOM (shadcn's order), so auto-capture focuses the first control. The role and
 * `aria-modal` are dropped while closed, so a hidden sheet never claims to be a modal. The trap's
 * auto-capture moves focus in on every open; on close, focus goes back to whatever had it when the
 * sheet opened, unless the page has already moved it somewhere outside the sheet. Content is never
 * destroyed on close, so drafts in a sheet's form survive closing it.
 *
 * Layering: the scrim is `z-[48]` and the panel `z-50`. The sticky `AppNav` is `z-[45]` (see
 * app-nav.component.ts), so the scrim has to outrank it to dim the nav, and stay under the panel.
 */
@Component({
  selector: "hlm-sheet",
  imports: [A11yModule, HlmIconButton],
  host: {
    "[class.pointer-events-none]": "!open()",
    "(document:keydown.escape)": "onEscape()",
  },
  template: `
    @if (_everOpened()) {
      <div
        class="bg-black/50 fixed inset-0 z-[48] transition-opacity motion-reduce:transition-none"
        [class.opacity-0]="!open()"
        [class.opacity-100]="open()"
        (click)="close()"
      ></div>
      <div
        [cdkTrapFocus]="open()"
        [cdkTrapFocusAutoCapture]="open()"
        class="bg-popover text-popover-foreground fixed z-50 flex flex-col shadow-lg transition-transform motion-reduce:transition-none"
        [class]="_panelClass()"
        [attr.inert]="open() ? null : ''"
        [attr.role]="open() ? 'dialog' : null"
        [attr.aria-modal]="open() ? 'true' : null"
        [attr.aria-labelledby]="_title()?.id ?? null"
      >
        <ng-content />
        <!-- Last, so the trap's auto-capture lands on the first control, not on Close. -->
        <button
          hlmIconBtn
          class="absolute top-4 right-3.5"
          aria-label="Close"
          title="Close"
          (click)="close()"
        >
          <svg
            viewBox="0 0 24 24"
            class="size-4"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    }
  `,
})
export class HlmSheet implements OnDestroy {
  readonly open = model(false);
  readonly side = model<"right" | "bottom" | "full">("right");
  // Opt-in so hosts with dense multi-column forms can widen without changing every consumer.
  readonly wide = input(false);
  /** Bottom sheets only, opt-in: from `sm` up the panel is a centred `max-w-lg` column instead of the
   * screen's full width, so the pinned Close sits beside a short prompt's content (the line alert
   * pre-prompt) rather than at the far edge of a desktop screen. */
  readonly narrow = input(false);

  private readonly scrollLock = inject(ScrollLock);
  private holdsScrollLock = false;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly isBrowser = injectIsBrowser();
  private wasOpen = false;
  protected readonly _everOpened = signal(false);
  protected readonly _title = contentChild(HlmSheetTitle, { descendants: true });

  protected readonly _panelClass = computed(() => {
    if (this.side() === "bottom") {
      // `inset-x-0` with a max width and auto margins centres a fixed box (CSS 2.1 §10.3.7).
      const column = this.narrow() ? "sm:mx-auto sm:max-w-lg sm:border-x" : "";
      return `inset-x-0 bottom-0 max-h-[90vh] rounded-t-xl border-t ${column} ${this.open() ? "translate-y-0" : "translate-y-full"}`;
    }
    if (this.side() === "full") {
      // Centered near-fullscreen modal rather than a slide-in edge panel. Unlike "bottom"/
      // "right", this one doesn't translate off-screen when closed (there's no edge for a
      // *centered* panel to slide behind) — confirmed live as a real bug from relying on
      // `scale-95` alone for the closed state: a 5% shrink is nowhere near enough to read as
      // "gone", so the modal appeared permanently stuck open even though `open()` had
      // correctly gone false and the click was registering. `invisible` (not `hidden`,
      // which Angular's own `@if (_everOpened())` above already governs) makes the closed
      // state definitively non-interactive and unseen rather than just slightly smaller.
      return `inset-4 sm:inset-10 max-h-none overflow-hidden rounded-xl border ${this.open() ? "scale-100 opacity-100" : "invisible scale-95 opacity-0"}`;
    }
    // Full-bleed on small screens (no width cap, no border) — a real side panel only once
    // there's enough width for it to look like one rather than just a squeezed page.
    const widthCap = this.wide() ? "sm:max-w-xl lg:max-w-2xl" : "sm:max-w-lg";
    return `inset-y-0 right-0 h-full w-full ${widthCap} sm:border-l ${this.open() ? "translate-x-0" : "translate-x-full"}`;
  });

  constructor() {
    // The backdrop is a fixed overlay, but that alone doesn't stop wheel/touch scroll
    // gestures over it from reaching and scrolling the page underneath — lock it explicitly
    // for as long as the sheet is open. The lock is shared (ScrollLock), so one sheet closing
    // never unlocks the page while another is still open.
    effect(() => {
      const isOpen = this.open();
      if (isOpen) {
        this._everOpened.set(true);
      }
      this.setScrollLocked(isOpen);
      this.trackFocus(isOpen);
    });
  }

  /** Remembers what had focus as the sheet opens and gives focus back to it as the sheet closes. */
  private trackFocus(isOpen: boolean): void {
    if (!this.isBrowser || isOpen === this.wasOpen) return;
    this.wasOpen = isOpen;
    const active = document.activeElement;
    if (isOpen) {
      const outer = active?.closest("hlm-sheet");
      const opener =
        (outer && outer !== this.host ? openers.get(outer) : undefined) ??
        (active instanceof HTMLElement && active !== document.body ? active : undefined);
      if (opener) openers.set(this.host, opener);
      return;
    }
    const opener = openers.get(this.host);
    openers.delete(this.host);
    // Focus the page already moved out of the sheet (a consumer focusing its own control) stays put.
    if (opener && (!active || active === document.body || this.host.contains(active))) {
      opener.focus();
    }
  }

  protected onEscape(): void {
    if (this.open()) {
      this.close();
    }
  }

  close(): void {
    this.open.set(false);
  }

  ngOnDestroy(): void {
    this.setScrollLocked(false);
  }

  private setScrollLocked(locked: boolean): void {
    if (locked === this.holdsScrollLock) return;
    this.holdsScrollLock = locked;
    if (locked) this.scrollLock.acquire();
    else this.scrollLock.release();
  }
}

/**
 * The sheet's top bar: the title (`hlmSheetTitle`) and any controls the consumer adds. The sheet's
 * Close button is pinned over its top-right corner, where the old per-sheet close buttons sat; the
 * right padding keeps the consumer's content clear of it.
 */
@Component({
  selector: "[hlmSheetHeader]",
  template: "<ng-content />",
  host: { class: "border-b p-5 pr-14" },
})
export class HlmSheetHeader {}

/**
 * The sheet's content, between header and footer. It always scrolls: a body that cannot scroll hides
 * whatever does not fit on a short screen, out of reach of touch. A sheet whose list should fill the
 * spare height adds `flex flex-col` and gives the list a floor (the line status sheet).
 */
@Component({
  selector: "[hlmSheetBody]",
  template: "<ng-content />",
  host: { class: "flex-1 overflow-y-auto overscroll-contain p-5" },
})
export class HlmSheetBody {}

@Component({
  selector: "[hlmSheetFooter]",
  template: "<ng-content />",
  host: { class: "flex items-center justify-between gap-2 border-t p-5" },
})
export class HlmSheetFooter {}
