import { provideZonelessChangeDetection, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { assetRuleTokens } from "../../core/methodology/asset-rule-tokens.util";
import { METHODOLOGY_SECTIONS, METRIC_DOCS } from "../../core/methodology/methodology.content";
import { SAMPLE_THRESHOLDS } from "../../../testing/asset-thresholds";
import { MethodologySectionComponent } from "./methodology-section.component";

/** The section with the most metrics, so the per-metric dates are many and not all the same. */
const SECTION = METHODOLOGY_SECTIONS.map((entry) => ({
  entry,
  docs: METRIC_DOCS.filter((doc) => doc.sectionId === entry.id),
})).sort((a, b) => b.docs.length - a.docs.length)[0];

describe("MethodologySectionComponent review dates", () => {
  let fixture: ComponentFixture<MethodologySectionComponent>;
  let root: HTMLElement;
  const isAdmin = signal(true);

  /** Renders the section with the clock at `today`. Only `Date` is faked, so rendering is unaffected. */
  async function render(today: string): Promise<void> {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(today));
    fixture = TestBed.createComponent(MethodologySectionComponent);
    fixture.componentRef.setInput("section", SECTION.entry);
    fixture.detectChanges();
    await fixture.whenStable();
    root = fixture.nativeElement as HTMLElement;
  }

  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>("li")];
  const pills = (el: ParentNode): NodeListOf<Element> =>
    el.querySelectorAll('[data-testid="needs-review"]');

  beforeEach(async () => {
    isAdmin.set(true);
    await TestBed.configureTestingModule({
      imports: [MethodologySectionComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthService, useValue: { isAdmin } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
  });

  it("has several metrics to tell apart", () => {
    expect(SECTION.docs.length).toBeGreaterThan(1);
  });

  it("shows each metric's own review date beside it, not the section's", async () => {
    await render("2026-10-22T12:00:00Z");

    expect(rows()).toHaveLength(SECTION.docs.length);
    SECTION.docs.forEach((doc, index) => {
      const shown = rows()[index].querySelector('[data-testid="metric-reviewed"]');
      expect(shown?.textContent?.trim(), doc.id).toBe(`Reviewed ${doc.lastReviewed}`);
    });
  });

  it("marks nothing for review while every date is recent", async () => {
    await render("2026-10-22T12:00:00Z");

    expect(pills(root)).toHaveLength(0);
  });

  it("shows the pill to an admin only, never to a rider", async () => {
    isAdmin.set(false);
    await render("2030-01-01T00:00:00Z");

    expect(pills(root)).toHaveLength(0);
    expect(rows()).toHaveLength(SECTION.docs.length); // the dates themselves stay public
  });

  it("lists a landed section's definitions in full, each with its own review date", async () => {
    const landed = METHODOLOGY_SECTIONS.find((entry) => entry.id === "equipment")!;
    const docs = METRIC_DOCS.filter((doc) => doc.sectionId === landed.id);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    fixture = TestBed.createComponent(MethodologySectionComponent);
    fixture.componentRef.setInput("section", landed);
    fixture.componentRef.setInput("values", assetRuleTokens(SAMPLE_THRESHOLDS));
    fixture.detectChanges();
    await fixture.whenStable();
    root = fixture.nativeElement as HTMLElement;

    expect(root.querySelectorAll("dt")).toHaveLength(docs.length);
    expect(root.querySelector("app-info-popover")).toBeNull();
    expect(root.querySelectorAll('[data-testid="metric-reviewed"]')).toHaveLength(docs.length);
    // The section's pill and one per definition.
    expect(pills(root)).toHaveLength(1 + docs.length);
  });

  it("marks the section and every metric once their dates are more than six months old", async () => {
    await render("2030-01-01T00:00:00Z");

    expect(pills(root)).toHaveLength(1 + SECTION.docs.length);
    expect(pills(root.querySelector("h2")!.parentElement!)).toHaveLength(1);
    for (const row of rows()) {
      expect(pills(row)).toHaveLength(1);
      expect(pills(row)[0].textContent?.trim()).toBe("Needs review");
    }
  });
});
