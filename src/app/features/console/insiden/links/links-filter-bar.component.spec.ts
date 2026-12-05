import { ComponentFixture, TestBed } from "@angular/core/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LinksFilterBarComponent } from "./links-filter-bar.component";

describe("LinksFilterBarComponent", () => {
  let fixture: ComponentFixture<LinksFilterBarComponent>;
  let root: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(LinksFilterBarComponent);
    fixture.componentRef.setInput("categories", [{ id: "c1", name: "Delay" }]);
    fixture.componentRef.setInput("lineOptions", [{ id: "l1", label: "Kelana Jaya" }]);
    fixture.componentRef.setInput("filterVehicleOptions", [{ id: "v1", label: "SCS 12" }]);
    fixture.componentRef.setInput("filterStationOptions", [{ id: "s1", label: "KL Sentral" }]);
    fixture.detectChanges();
    root = fixture.nativeElement as HTMLElement;
  });

  /** Sets the control's value and fires the event the template listens to, like a user would. */
  function edit(control: HTMLElement | null, value: string, event: "input" | "change"): void {
    if (!control) throw new Error("control not rendered");
    (control as HTMLInputElement | HTMLSelectElement).value = value;
    control.dispatchEvent(new Event(event, { bubbles: true }));
  }

  it("reports the search box as you type", () => {
    const spy = vi.fn();
    fixture.componentInstance.searchInput.subscribe(spy);
    edit(root.querySelector("input[type='text']"), "twitter.com", "input");
    expect(spy).toHaveBeenCalledWith("twitter.com");
  });

  it("reports the category, line, vehicle and station selects", () => {
    const category = vi.fn();
    const line = vi.fn();
    const vehicle = vi.fn();
    const station = vi.fn();
    fixture.componentInstance.categoryChange.subscribe(category);
    fixture.componentInstance.filterLineChange.subscribe(line);
    fixture.componentInstance.filterVehicleChange.subscribe(vehicle);
    fixture.componentInstance.filterStationChange.subscribe(station);

    const selects = root.querySelectorAll<HTMLSelectElement>("select");
    // Order in the template: category, status, visibility, line, vehicle, station.
    edit(selects[0], "c1", "change");
    edit(selects[3], "l1", "change");
    edit(selects[4], "v1", "change");
    edit(selects[5], "s1", "change");

    expect(category).toHaveBeenCalledWith("c1");
    expect(line).toHaveBeenCalledWith("l1");
    expect(vehicle).toHaveBeenCalledWith("v1");
    expect(station).toHaveBeenCalledWith("s1");
  });

  it("reports the status and visibility selects as their union members", () => {
    const completed = vi.fn();
    const visibility = vi.fn();
    fixture.componentInstance.completedChange.subscribe(completed);
    fixture.componentInstance.visibilityChange.subscribe(visibility);

    const selects = root.querySelectorAll<HTMLSelectElement>("select");
    edit(selects[1], "completed", "change");
    edit(selects[2], "hidden", "change");

    expect(completed).toHaveBeenCalledWith("completed");
    expect(visibility).toHaveBeenCalledWith("hidden");
  });

  it("reports both ends of the occurred-between range", () => {
    const from = vi.fn();
    const to = vi.fn();
    fixture.componentInstance.dateFromInput.subscribe(from);
    fixture.componentInstance.dateToInput.subscribe(to);

    edit(root.querySelector("[aria-label='Occurred from date']"), "2026-10-01", "input");
    edit(root.querySelector("[aria-label='Occurred to date']"), "2026-10-31", "input");

    expect(from).toHaveBeenCalledWith("2026-10-01");
    expect(to).toHaveBeenCalledWith("2026-10-31");
  });

  describe("held values", () => {
    const two = (prefix: string) => [
      { id: `${prefix}1`, label: `${prefix} one`, name: `${prefix} one` },
      { id: `${prefix}2`, label: `${prefix} two`, name: `${prefix} two` },
    ];
    /** Category, line, vehicle and station, in template order. */
    const ALL = ["All categories", "All lines", "All vehicles", "All stations"];

    /** A new bar whose values are set before its first render, so before the options exist. */
    function render(held: [string, string, string, string]) {
      const bar = TestBed.createComponent(LinksFilterBarComponent);
      bar.componentRef.setInput("categories", two("c"));
      bar.componentRef.setInput("lineOptions", two("l"));
      bar.componentRef.setInput("filterVehicleOptions", two("v"));
      bar.componentRef.setInput("filterStationOptions", two("s"));
      const hold = (values: [string, string, string, string]) => {
        const [category, line, vehicle, station] = values;
        bar.componentRef.setInput("categoryId", category);
        bar.componentRef.setInput("filterLineId", line);
        bar.componentRef.setInput("filterVehicleId", vehicle);
        bar.componentRef.setInput("filterStationId", station);
        bar.detectChanges();
      };
      hold(held);
      const selects = () => {
        const all = (bar.nativeElement as HTMLElement).querySelectorAll("select");
        return [all[0], all[3], all[4], all[5]];
      };
      return {
        hold,
        values: () => selects().map((select) => select.value),
        texts: () => selects().map((select) => select.selectedOptions[0]?.textContent?.trim()),
        selects,
      };
    }

    it("shows each value it holds, not the first option", () => {
      const bar = render(["c2", "l2", "v2", "s2"]);

      expect(bar.values()).toEqual(["c2", "l2", "v2", "s2"]);
    });

    it("shows All … for an empty value, also after a reset", () => {
      const bar = render(["", "", "", ""]);
      expect(bar.texts()).toEqual(ALL);

      bar.hold(["c2", "l2", "v2", "s2"]);
      bar.hold(["", "", "", ""]);

      expect(bar.texts()).toEqual(ALL);
      expect(bar.values()).toEqual(["", "", "", ""]);
    });

    // A rider's own pick, then Reset: the browser's selection must follow the value back.
    it("shows All … after a reset that follows a pick made in the browser", () => {
      const bar = render(["", "", "", ""]);
      const [category] = bar.selects();
      category.value = "c2";
      category.dispatchEvent(new Event("change"));
      bar.hold(["c2", "", "", ""]);

      bar.hold(["", "", "", ""]);

      expect(bar.texts()[0]).toBe("All categories");
    });

    it("never shows All … over a value that no option holds", () => {
      const bar = render(["c9", "l9", "v9", "s9"]);

      expect(bar.values()).toEqual(["c9", "l9", "v9", "s9"]);
      expect(bar.texts()).toEqual(["Not listed", "Not listed", "Not listed", "Not listed"]);
    });
  });
});
