import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { CUSTOM_ELEMENTS_SCHEMA, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, describe, expect, it } from "vitest";

import { flushPublicDoc } from "../../../testing/firestore-rest";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { PublicGdprDocument } from "./data/gdpr.model";
import { GdprPage } from "./gdpr.page";

const DOC: PublicGdprDocument = {
  definition: "GDPR is <strong>the</strong> EU data law.",
  intro: "Where we stand.",
  details: [
    {
      title: "Lawfulness",
      children: [
        { title: "Consent", adhered: true, details: "We ask first.", notes: "Reviewed in 2026." },
        { title: "Erasure", adhered: false, details: "Not yet automated." },
      ],
    },
  ],
};

describe("GdprPage", () => {
  let fixture: ComponentFixture<GdprPage>;
  let root: HTMLElement;
  let httpMock: HttpTestingController;

  function detect(): void {
    fixture.detectChanges();
  }

  /** Answers the page's read of `public/gdpr` (`undefined` = no such document, a 404). */
  async function answer(doc: PublicGdprDocument | undefined, errorStatus?: number): Promise<void> {
    flushPublicDoc(httpMock, "gdpr", doc, errorStatus);
    await fixture.whenStable();
    detect();
  }

  function buttonWithText(text: string): HTMLButtonElement {
    const match = [...root.querySelectorAll("button")].find(
      (b) => (b.textContent ?? "").trim() === text,
    );
    if (!match) throw new Error(`button "${text}" not rendered`);
    return match;
  }

  async function createPage(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [GdprPage],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    })
      // Shell children pull in live services; the page's own markup is what's under test.
      .overrideComponent(GdprPage, {
        remove: { imports: [AppNavComponent, AppFooterComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GdprPage);
    root = fixture.nativeElement as HTMLElement;
    detect();
  }

  afterEach(() => {
    // One read per visit: no live listener, and no request left unanswered.
    httpMock?.verify();
    fixture?.destroy();
  });

  it("shows skeleton blocks until the document lands", async () => {
    await createPage();

    expect(root.querySelectorAll("[hlmSkeleton]")).toHaveLength(2);
    // At least a screen tall, so the footer does not jump when the text lands.
    expect(root.querySelector("main")?.classList).toContain("min-h-screen");
    expect(root.querySelector('[data-testid="gdpr-loading"]')).not.toBeNull();
    expect(root.querySelector("details")).toBeNull();

    await answer(DOC);

    expect(root.querySelector("[hlmSkeleton]")).toBeNull();
  });

  it("renders the definition, intro, each group and every item with its adherence badge", async () => {
    await createPage();
    await answer(DOC);

    expect(root.querySelector("h1")?.textContent?.trim()).toBe("GDPR");
    expect(root.querySelector("strong")?.textContent).toBe("the");
    expect(root.textContent).toContain("Where we stand.");
    expect(root.querySelector("h2")?.textContent?.trim()).toBe("Lawfulness");

    const items = [...root.querySelectorAll("details")];
    expect(items.map((item) => item.querySelector("summary span")?.textContent?.trim())).toEqual([
      "Consent",
      "Erasure",
    ]);
    expect(items.map((item) => item.querySelector("[hlmBadge]")?.textContent?.trim())).toEqual([
      "Adhered",
      "Not adhered",
    ]);
    // A note is shown after a rule, and only when the item has one.
    expect(items[0].textContent).toContain("Reviewed in 2026.");
    expect(items[1].querySelector("hr")).toBeNull();
    expect(root.textContent).not.toContain("No GDPR information has been published yet.");
  });

  it("strips a script out of the admin-authored HTML before it reaches the DOM", async () => {
    await createPage();
    await answer({ ...DOC, intro: 'Safe<script data-testid="evil">alert(1)</script> text' });

    expect(root.querySelector('[data-testid="evil"]')).toBeNull();
    expect(root.textContent).toContain("Safe");
  });

  it("never puts the admin HTML's paragraphs inside a <p>, which the browser would split (NG0500)", async () => {
    await createPage();
    await answer({ ...DOC, definition: "<p>One</p><p>Two</p>", intro: "<p>Three</p>" });

    expect(root.querySelector("p p")).toBeNull();
    expect(root.textContent).toContain("Two");
    expect(root.textContent).toContain("Three");
  });

  it("shows the empty message when the document is missing", async () => {
    await createPage();
    await answer(undefined);

    expect(root.textContent).toContain("No GDPR information has been published yet.");
    expect(root.querySelector("details")).toBeNull();
    expect(root.querySelector("[role='alert']")).toBeNull();
  });

  it("shows the empty message when the document has no groups", async () => {
    await createPage();
    await answer({ definition: "", intro: "", details: [] });

    expect(root.textContent).toContain("No GDPR information has been published yet.");
  });

  it("shows an error with Retry when the read fails, and Retry reads again", async () => {
    await createPage();
    await answer(undefined, 503);

    expect(root.textContent).toContain("Couldn't load the GDPR information");

    buttonWithText("Retry").click();
    detect();

    // The skeleton is back while the second read runs.
    expect(root.textContent).not.toContain("Couldn't load the GDPR information");
    expect(root.querySelector("[hlmSkeleton]")).not.toBeNull();

    await answer(DOC);

    expect(root.querySelectorAll("details")).toHaveLength(2);
  });
});
