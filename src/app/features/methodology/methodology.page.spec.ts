import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { CUSTOM_ELEMENTS_SCHEMA, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By, Meta } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import { beforeEach, describe, expect, it } from "vitest";

import { assetRuleTokens } from "../../core/methodology/asset-rule-tokens.util";
import { METRIC_DOCS, METHODOLOGY_SECTIONS } from "../../core/methodology/methodology.content";
import {
  methodologyTokenValues,
  renderMethodologyCopy,
} from "../../core/methodology/methodology-render.util";
import { SAMPLE_THRESHOLDS } from "../../../testing/asset-thresholds";
import { environment } from "../../../environments/environment";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { InfoPopover } from "../../ui/info-popover/info-popover";
import { MethodologyPage } from "./methodology.page";
import { MethodologySectionComponent } from "./methodology-section.component";

/**
 * Composition test for `/methodology`: the registry is the contract, so every expected value
 * (section ids, headings, dates, owner routes, metric counts and popover copy) is derived from
 * `METHODOLOGY_SECTIONS` / `METRIC_DOCS` at test time rather than hardcoded here — a sibling task
 * may add a metric doc without touching this spec.
 */
describe("methodology page", () => {
  let fixture: ComponentFixture<MethodologyPage>;
  let root: HTMLElement;
  let http: HttpTestingController;

  /** Lets an answer land. Not `whenStable()`: an unanswered request is a pending task. */
  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }
    fixture.detectChanges();
  }

  const rulesRequest = () =>
    http.expectOne((request) =>
      String((request.body as { query?: string })?.query).includes("query AssetRules"),
    );

  const answerRules = async (enabled = true): Promise<void> => {
    rulesRequest().flush({ data: { assetRules: { ...SAMPLE_THRESHOLDS, enabled } } });
    await settle();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MethodologyPage],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    })
      // The shell (nav/footer) drags in Firestore-shaped deps and a version poll this
      // composition test doesn't care about — drop them and allow the tags as inert elements,
      // the same pattern home.page.spec.ts uses.
      .overrideComponent(MethodologyPage, {
        remove: { imports: [AppNavComponent, AppFooterComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MethodologyPage);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });

  function sectionEl(id: string): HTMLElement {
    const el = root.querySelector<HTMLElement>(`section[id="${id}"]`);
    if (!el) throw new Error(`section #${id} not rendered`);
    return el;
  }

  function textOf(el: HTMLElement): string {
    return (el.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  it("renders the h1 and sets a one-paragraph meta description", () => {
    expect(root.querySelector("h1")?.textContent?.trim()).toBe("How this is counted");

    const description =
      TestBed.inject(Meta).getTag('name="description"')?.getAttribute("content") ?? "";
    expect(description.length).toBeGreaterThan(40);
    expect(description).not.toContain("{{");
  });

  it("renders every registry section, in order, with its heading and last-reviewed date", () => {
    expect([...root.querySelectorAll("section[id]")].map((el) => el.id)).toEqual(
      METHODOLOGY_SECTIONS.map((entry) => entry.id),
    );

    for (const entry of METHODOLOGY_SECTIONS) {
      const el = sectionEl(entry.id);
      const heading = [...el.querySelectorAll("h2")].find(
        (candidate) => textOf(candidate as HTMLElement) === entry.title,
      );
      expect(heading, entry.id).toBeDefined();
      expect(textOf(el), entry.id).toContain(`Last reviewed ${entry.lastReviewed}`);
    }
  });

  it("links each owned section to its feature route and names the owning spec while it waits", () => {
    for (const entry of METHODOLOGY_SECTIONS) {
      const el = sectionEl(entry.id);
      if (entry.ownerRoute !== null) {
        expect(el.querySelector(`a[href="${entry.ownerRoute}"]`), entry.id).not.toBeNull();
      } else {
        expect(el.querySelector("a"), entry.id).toBeNull();
        if (entry.inProgress) {
          expect(textOf(el), entry.id).toContain(entry.sourceSpec);
        } else {
          expect(textOf(el), entry.id).not.toContain(entry.sourceSpec);
        }
      }
    }
  });

  it("renders the sources section in progress, naming DATA_PROVENANCE.md", () => {
    const note = sectionEl("sources").querySelector('[data-testid="in-progress"]');
    expect(note).not.toBeNull();
    expect(textOf(note as HTMLElement)).toContain("DATA_PROVENANCE.md");
  });

  it("renders every in-progress section's owning spec, with no unresolved token anywhere", () => {
    for (const entry of METHODOLOGY_SECTIONS.filter((section) => section.inProgress)) {
      const el = sectionEl(entry.id);
      expect(el.querySelector('[data-testid="in-progress"]'), entry.id).not.toBeNull();
      expect(textOf(el), entry.id).toContain(entry.sourceSpec);
    }
    expect(textOf(root)).not.toContain("{{");
  });

  it("renders the disclaimer directly under the h1 and again as the last block", () => {
    const notes = [...root.querySelectorAll<HTMLElement>('[data-testid="disclaimer-note"]')];
    expect(notes.length).toBe(2);

    const firstSection = sectionEl(METHODOLOGY_SECTIONS[0].id);
    const lastSection = sectionEl(METHODOLOGY_SECTIONS[METHODOLOGY_SECTIONS.length - 1].id);
    expect(
      notes[0].compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      notes[1].compareDocumentPosition(lastSection) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  it("renders one info popover per waiting metric doc, with registry content and a link", () => {
    const sectionNodes = fixture.debugElement.queryAll(By.directive(MethodologySectionComponent));
    expect(sectionNodes.length).toBe(METHODOLOGY_SECTIONS.length);

    for (const node of sectionNodes) {
      const entry = (node.componentInstance as MethodologySectionComponent).section();
      const expectedDocs = entry.inProgress
        ? METRIC_DOCS.filter((metric) => metric.sectionId === entry.id)
        : [];
      const popovers = node.queryAll(By.directive(InfoPopover));
      expect(popovers.length, entry.id).toBe(expectedDocs.length);

      expect(
        popovers.map((popover) => (popover.componentInstance as InfoPopover).content()).sort(),
        entry.id,
      ).toEqual(expectedDocs.map((doc) => renderMethodologyCopy(doc.definition)).sort());

      for (const popover of popovers) {
        expect((popover.componentInstance as InfoPopover).link()).toEqual({
          text: "How this is counted",
          routerLink: "/methodology",
          fragment: entry.id,
        });
      }
    }

    const waiting = new Set(
      METHODOLOGY_SECTIONS.filter((entry) => entry.inProgress).map((entry) => entry.id),
    );
    expect(root.querySelectorAll("app-info-popover").length).toBe(
      METRIC_DOCS.filter((metric) => waiting.has(metric.sectionId)).length,
    );
  });

  describe("lifts and escalators: the numbers are the backend's", () => {
    const equipment = () => sectionEl("equipment");
    const docs = METRIC_DOCS.filter((metric) => metric.sectionId === "equipment");

    it("says it is loading them, and shows no definition with a hole in it", () => {
      expect(textOf(equipment())).toContain("Loading the current numbers…");
      expect(equipment().querySelector("dl")).toBeNull();
      expect(textOf(root)).not.toContain("{{");
    });

    it("lists every definition in full, with the numbers the backend sent", async () => {
      await answerRules();

      const tokens = { ...methodologyTokenValues(), ...assetRuleTokens(SAMPLE_THRESHOLDS) };
      expect(docs.length).toBeGreaterThan(5);
      for (const doc of docs) {
        expect(textOf(equipment()), doc.id).toContain(doc.title);
        expect(textOf(equipment()), doc.id).toContain(
          renderMethodologyCopy(doc.definition, tokens),
        );
      }
      expect(textOf(equipment())).toContain("3 riders");
      expect(textOf(equipment())).toContain("48 hours");
      expect(textOf(equipment())).toContain(`Reviewed ${docs[0].lastReviewed}`);
      expect(textOf(equipment())).not.toContain("Loading the current numbers…");
      expect(textOf(root)).not.toContain("{{");
    });

    it("offers a retry, not a made-up number, when the backend cannot be reached", async () => {
      rulesRequest().flush("down", { status: 502, statusText: "Bad Gateway" });
      await settle();

      expect(textOf(equipment())).toContain("Couldn't load the current numbers.");
      expect(equipment().querySelector("dl")).toBeNull();
      expect(equipment().querySelector('[data-testid="open-data-download"]')).toBeNull();

      const retry = [...equipment().querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Try Now",
      )!;
      retry.click();
      await settle();
      await answerRules();

      expect(textOf(equipment())).toContain("3 riders");
      expect(textOf(equipment())).not.toContain("Couldn't load the current numbers.");
    });
  });

  describe("lifts and escalators: the open-data download (a licence duty)", () => {
    const download = () =>
      sectionEl("equipment").querySelector('[data-testid="open-data-download"]');

    it("is offered, with its licence and the credit, while reporting is switched on", async () => {
      expect(download()).toBeNull();
      await answerRules(true);

      expect(
        download()?.querySelector('[data-testid="open-data-link"]')?.getAttribute("href"),
      ).toBe(`${environment.backendUrl}operation/equipment.csv`);
      expect(download()?.querySelector('[data-testid="odbl-link"]')).not.toBeNull();
      expect(download()?.querySelector('[data-testid="osm-credit"]')).not.toBeNull();
    });

    it("is not offered while reporting is switched off", async () => {
      await answerRules(false);

      expect(sectionEl("equipment").querySelector("dl")).not.toBeNull();
      expect(download()).toBeNull();
    });
  });

  it("names a licence or a data source only in the open-data download", async () => {
    // The sources list is the backend's to say; the licence of the download is the site's own duty.
    await answerRules(true);
    const copy = root.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[data-testid="open-data-download"]').forEach((node) => node.remove());

    expect(copy.innerHTML).not.toMatch(/CC[- ]?BY|ODbL|OpenStreetMap|data\.gov\.my/i);
  });
});
