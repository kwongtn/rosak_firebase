import { Injectable, signal } from "@angular/core";

/** Where the report sheet opens: the unit list, one unit, or "Not in this list". */
export type FaultSheetStart =
  { step: "pick" } | { step: "unit"; assetId: string } | { step: "add" };

/**
 * Opens and closes the station's report sheet (provided by `StationEquipmentComponent`, one per
 * station page). The sheet itself is deferred until the first open, so a rider who never reports
 * never downloads it. Every open starts fresh: `opened` counts opens, and the sheet resets its steps
 * when it changes.
 */
@Injectable()
export class FaultSheetService {
  readonly isOpen = signal(false);
  readonly start = signal<FaultSheetStart>({ step: "pick" });
  readonly opened = signal(0);
  /** The unit the sheet is on, or the new unit once sent: where focus belongs if the control that
   *  opened the sheet is gone when it closes. */
  unitKey: string | null = null;
  private readonly _returns = signal(0);
  /** Counts the moments the page should check where focus is (spec 9.4). */
  readonly returns = this._returns.asReadonly();

  open(start: FaultSheetStart): void {
    this.unitKey = start.step === "unit" ? start.assetId : null;
    this.start.set(start);
    this.opened.update((n) => n + 1);
    this.isOpen.set(true);
  }

  setOpen(open: boolean): void {
    if (!open && this.isOpen()) this.handBack();
    this.isOpen.set(open);
  }

  /** Asks the page to check focus: the sheet closed, or its send answered after that. */
  handBack(): void {
    this._returns.update((n) => n + 1);
  }
}

/**
 * `scroll-padding-top` for a page under the sticky `<app-nav>`, which is 3.8rem tall at any text
 * size: a control that takes focus is scrolled clear of it (spec 9.4, WCAG 2.4.11).
 * shortcut: leaves out the offline strip under the nav; measure the nav if offline reading with a
 * focused control matters.
 */
export const STICKY_NAV_SCROLL_PADDING = "4.5rem";

/** Nothing has focus, or only something inside a closed (`inert`) panel. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active.closest("[inert]") !== null;
}
