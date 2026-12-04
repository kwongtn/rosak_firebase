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

  open(start: FaultSheetStart): void {
    this.start.set(start);
    this.opened.update((n) => n + 1);
    this.isOpen.set(true);
  }

  setOpen(open: boolean): void {
    this.isOpen.set(open);
  }
}
