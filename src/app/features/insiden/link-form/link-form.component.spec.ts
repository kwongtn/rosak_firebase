import { type WritableSignal } from "@angular/core";
import { provideZonelessChangeDetection } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../../core/auth/auth.service";
import { GraphQLClient, GraphQLRequestError } from "../../../core/graphql/graphql-client";
import { ToastService } from "../../../ui/toast/toast.service";
import { SUBMIT_SOCIAL_MEDIA_LINK_MUTATION } from "../data/insiden.queries";
import { LinkSheetService } from "../data/link-sheet.service";
import { UPDATE_SOCIAL_MEDIA_LINK_MUTATION } from "../data/social-links.queries";
import { LinkFormComponent } from "./link-form.component";

interface LinkFormModel {
  url: string;
  title: string;
  /** datetime-local value; "" when unset. Mirrors the component's own (private) model. */
  occurredAt: string;
}

interface ComponentUnderTest {
  model: WritableSignal<LinkFormModel>;
  isSubmitting: WritableSignal<boolean>;
  referenceResource: { reload(): void };
  submit(): Promise<void>;
  clear(): void;
}

function asTestable(fixture: ComponentFixture<LinkFormComponent>): ComponentUnderTest {
  return fixture.componentInstance as unknown as ComponentUnderTest;
}

const REFERENCE = {
  data: {
    lines: [],
    stations: [],
    calendarIncidentCategories: [{ id: "C1", name: "Just Reporting" }],
  },
};

function filledModel(): LinkFormModel {
  return { url: "https://x.com/prasarana/status/1", title: "Service update", occurredAt: "" };
}

/**
 * Waits for the reference query to land AND lets the component's effects run, so edit
 * hydration has actually happened before a test reads `model()`.
 */
async function settle(fixture: ComponentFixture<LinkFormComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
}

describe("LinkFormComponent", () => {
  let requestMock: ReturnType<typeof vi.fn>;
  let toastMocks: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let authMocks: { isLoggedIn: ReturnType<typeof vi.fn>; isAdmin: ReturnType<typeof vi.fn> };
  let sheet: InstanceType<typeof LinkSheetService>;
  let fixture: ComponentFixture<LinkFormComponent>;
  let httpMock: HttpTestingController;

  function configureTestingModule(): Promise<void> {
    return TestBed.configureTestingModule({
      imports: [LinkFormComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: { ...authMocks },
        },
        { provide: GraphQLClient, useValue: { request: requestMock } },
        { provide: ToastService, useValue: toastMocks },
      ],
    }).compileComponents();
  }

  beforeEach(async () => {
    requestMock = vi.fn().mockResolvedValue({ submitSocialMediaLink: { ok: true } });
    toastMocks = { success: vi.fn(), error: vi.fn() };
    authMocks = { isLoggedIn: vi.fn(() => true), isAdmin: vi.fn(() => false) };

    await configureTestingModule();

    sheet = TestBed.inject(LinkSheetService);
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LinkFormComponent);
    fixture.detectChanges();
    const referenceRequest = httpMock.expectOne((r) => r.method === "POST");
    referenceRequest.flush({
      data: {
        lines: [],
        stations: [],
        calendarIncidentCategories: [{ id: "C1", name: "Just Reporting" }],
      },
    });
    await fixture.whenStable();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it("shows the read-only incident context line when opened from a card", () => {
    sheet.open({ incidentId: "7", incidentTitle: "KL Sentral flood" });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Linking to incident:");
    expect(fixture.nativeElement.textContent).toContain("KL Sentral flood");
  });

  it("falls back to the incident id when the context carries no title", () => {
    sheet.open({ incidentId: "7", incidentTitle: null });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Linking to incident:");
    expect(fixture.nativeElement.textContent).toContain("7");
  });

  it("injects incidentId into the SUBMIT vars when a context is set", async () => {
    sheet.open({ incidentId: "7", incidentTitle: "KL Sentral flood" });
    const component = asTestable(fixture);
    component.model.set(filledModel());

    await component.submit();

    expect(requestMock).toHaveBeenCalledTimes(1);
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(SUBMIT_SOCIAL_MEDIA_LINK_MUTATION);
    expect(vars.input.incidentId).toBe("7");
    expect(toastMocks.success).toHaveBeenCalledTimes(1);
    expect(sheet.isOpen()).toBe(false);
    expect(sheet.context()).toBeNull();
  });

  it("omits incidentId entirely for contextless just-dumping submissions", async () => {
    sheet.open();
    const component = asTestable(fixture);
    component.model.set(filledModel());

    await component.submit();

    const [, vars] = requestMock.mock.calls[0];
    expect(vars.input).not.toHaveProperty("incidentId");
  });

  it("pre-fills the mandatory 'Just Reporting' category on a new submission", async () => {
    sheet.open();
    await fixture.whenStable();
    const component = asTestable(fixture);
    component.model.set(filledModel());

    await component.submit();

    const [, vars] = requestMock.mock.calls[0];
    expect(vars.input.categoryIds).toEqual(["C1"]);
  });

  it("resets the context on clear so a stale incident cannot leak into the next submission", async () => {
    sheet.open({ incidentId: "7", incidentTitle: "KL Sentral flood" });
    const component = asTestable(fixture);
    component.model.set(filledModel());

    component.clear();

    expect(sheet.context()).toBeNull();
    expect(component.model()).toEqual({ url: "", title: "", occurredAt: "" });
    component.model.set(filledModel());
    await component.submit();
    const [, vars] = requestMock.mock.calls[0];
    expect(vars.input).not.toHaveProperty("incidentId");
  });

  it("clears the incident context when the sheet closes", async () => {
    sheet.open({ incidentId: "7", incidentTitle: "KL Sentral flood" });
    fixture.detectChanges();
    await fixture.whenStable();

    sheet.close();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(sheet.context()).toBeNull();
  });

  it("hydrates the form and flags edit mode when opened for an existing link", async () => {
    const link = makeLink();
    sheet.openEdit(link);
    await settle(fixture);

    expect(fixture.componentInstance.isEditing()).toBe(true);
    const component = asTestable(fixture);
    expect(component.model()).toEqual({
      url: link.url,
      title: link.title,
      occurredAt: "2026-08-01T08:30",
    });
  });

  it("pre-fills the url field from a create-open prefill", async () => {
    sheet.open(undefined, { url: "https://example.com/prefilled" });
    fixture.detectChanges();
    await fixture.whenStable();

    const component = asTestable(fixture);
    expect(component.model().url).toBe("https://example.com/prefilled");
  });

  it("ignores the prefill when the sheet opens in edit mode", async () => {
    const link = makeLink();
    sheet.open(undefined, { url: "https://example.com/prefilled" });
    sheet.openEdit(link);
    await settle(fixture);

    const component = asTestable(fixture);
    expect(component.model()).toEqual({
      url: link.url,
      title: link.title,
      occurredAt: "2026-08-01T08:30",
    });
  });

  it("consumes the prefill once: reopening after a close without a new prefill is blank", async () => {
    sheet.open(undefined, { url: "https://example.com/prefilled" });
    fixture.detectChanges();
    await fixture.whenStable();
    const component = asTestable(fixture);
    expect(component.model().url).toBe("https://example.com/prefilled");

    sheet.close();
    fixture.detectChanges();
    await fixture.whenStable();

    sheet.open();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.model()).toEqual({ url: "", title: "", occurredAt: "" });
  });

  it("re-applies a new prefill on a second create-open after a close", async () => {
    sheet.open(undefined, { url: "https://example.com/first" });
    fixture.detectChanges();
    await fixture.whenStable();
    const component = asTestable(fixture);
    expect(component.model().url).toBe("https://example.com/first");

    sheet.close();
    fixture.detectChanges();
    await fixture.whenStable();

    sheet.open(undefined, { url: "https://example.com/second" });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.model().url).toBe("https://example.com/second");
  });

  it("sends the UPDATE mutation with the link id for edits", async () => {
    const link = makeLink();
    sheet.openEdit(link);
    await settle(fixture);
    const component = asTestable(fixture);

    await component.submit();

    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(UPDATE_SOCIAL_MEDIA_LINK_MUTATION);
    expect(vars.socialMediaLinkId).toBe(link.id);
    expect(vars.input).toEqual({
      url: link.url,
      title: link.title,
      lineIds: ["4"],
      vehicleIds: ["5"],
      stationIds: ["6"],
      categoryIds: ["9"],
      // Re-sent because `SocialMediaLinkInput` is replace-not-patch — dropping it would leave
      // the backend to decide, and a coerced `undefined` is indistinguishable from omitted.
      occurredAt: "2026-08-01T08:30:00",
    });
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(sheet.isOpen()).toBe(false);
  });

  it("closes the edit with the admin toast when an admin saves", async () => {
    authMocks.isAdmin.mockReturnValue(true);
    sheet.openEdit(makeLink());
    fixture.detectChanges();
    await fixture.whenStable();
    const component = asTestable(fixture);

    await component.submit();

    expect(toastMocks.success).toHaveBeenCalledWith("Link updated", "Your changes are live.");
    expect(sheet.editTarget()).toBeNull();
  });

  it("closes the edit with the review toast when a submitter saves", async () => {
    sheet.openEdit(makeLink());
    fixture.detectChanges();
    await fixture.whenStable();
    const component = asTestable(fixture);

    await component.submit();

    expect(toastMocks.success).toHaveBeenCalledWith(
      "Link updated",
      "An admin will review the changes.",
    );
    expect(sheet.editTarget()).toBeNull();
  });

  it("toasts and rethrows when the submit fails for a non-GraphQL reason (offline, 5xx)", async () => {
    // Only a GraphQLRequestError is toasted (by GraphQLClient). A dropped tunnel or a 502 reaches
    // the catch as an HttpErrorResponse and used to leave a re-enabled button and no message.
    const outage = new HttpErrorResponse({ status: 502, statusText: "Bad Gateway" });
    requestMock.mockRejectedValueOnce(outage);
    sheet.open();
    const component = asTestable(fixture);
    component.model.set(filledModel());

    await expect(component.submit()).rejects.toBe(outage);

    expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn't submit",
      "Check your connection and try again.",
    );
    expect(sheet.isOpen()).toBe(true);
    expect(component.isSubmitting()).toBe(false);
  });

  it("stays busy and sends one mutation when submit runs again while the first is in flight", async () => {
    // Enter in the URL field reaches submit() past the sheet's disabled Submit button.
    let answer!: (value: unknown) => void;
    requestMock.mockReturnValueOnce(new Promise((done) => (answer = done)));
    sheet.open();
    const component = asTestable(fixture);
    component.model.set(filledModel());

    const first = component.submit();
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
    await component.submit();
    // Signal Forms' submit() already ignores a call while one runs, but the second call used to
    // clear the busy flag on its way out, re-enabling Submit with the first request in flight.
    expect(component.isSubmitting()).toBe(true);
    answer({ submitSocialMediaLink: { ok: true } });
    await first;

    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(toastMocks.success).toHaveBeenCalledTimes(1);
  });

  it("adds no toast of its own for a GraphQL rejection, which GraphQLClient already showed", async () => {
    requestMock.mockRejectedValueOnce(new GraphQLRequestError([{ message: "Duplicate link" }]));
    sheet.open();
    const component = asTestable(fixture);
    component.model.set(filledModel());

    await component.submit();

    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(toastMocks.error).not.toHaveBeenCalled();
    expect(sheet.isOpen()).toBe(true);
  });

  it("resets the edit target on clear so a stale link cannot be re-saved", () => {
    sheet.openEdit(makeLink());
    const component = asTestable(fixture);

    component.clear();

    expect(sheet.editTarget()).toBeNull();
    expect(component.model()).toEqual({ url: "", title: "", occurredAt: "" });
    expect(fixture.componentInstance.isEditing()).toBe(false);
  });

  // ---------------------------------------------------------------------------------------
  // "When did this happen?" (`occurredAt`) — the optional event instant, which is NOT `created`.
  //
  // Every case below asserts on the VARIABLES object handed to `GraphQLClient.request`, because
  // the whole feature is a payload question: three different inputs (empty / filled / cleared)
  // have to become three different wire spellings, and "the submit didn't throw" cannot tell
  // them apart. The create/update asymmetry below is the trap worth pinning.
  // ---------------------------------------------------------------------------------------

  describe("occurredAt on create", () => {
    it("OMITS the key entirely when the field is left blank, rather than sending null", async () => {
      // Both spellings mean "stamp the submission instant" server-side on create, but omitting
      // is the honest one: `null` on the wire reads as an intent to clear a value that was
      // never set, and would be indistinguishable from the update path's deliberate reset.
      sheet.open();
      await settle(fixture);
      const component = asTestable(fixture);
      component.model.set(filledModel());

      await component.submit();

      const [mutation, vars] = requestMock.mock.calls[0];
      expect(mutation).toBe(SUBMIT_SOCIAL_MEDIA_LINK_MUTATION);
      expect(vars.input).not.toHaveProperty("occurredAt");
    });

    it("sends the wall time the rider typed, with no offset and no UTC conversion", async () => {
      // The 8-hour-bug guard: the backend column is naive local (`USE_TZ = False`), so a `Z`
      // or a `+08:00` here would shift every stored event instant.
      sheet.open();
      await settle(fixture);
      const component = asTestable(fixture);
      component.model.set({ ...filledModel(), occurredAt: "2026-08-01T08:30" });

      await component.submit();

      const [, vars] = requestMock.mock.calls[0];
      expect(vars.input).toHaveProperty("occurredAt", "2026-08-01T08:30:00");
      expect(vars.input.occurredAt).not.toContain("Z");
      expect(vars.input.occurredAt).not.toContain("+");
    });

    it("says the field is Malaysia time, since the rider's own clock may not be", async () => {
      sheet.open();
      await settle(fixture);

      const hint = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="kl-time-hint"]',
      );
      expect(hint?.textContent?.trim()).toBe("Malaysia time (UTC+8)");
    });

    it("never reads the report instant (`created`) into the field — they are different things", async () => {
      // Guards a plausible-looking "helpful" default: pre-filling the box with now() would make
      // the rider's backdated post land at report time and would break SSR (two different
      // `value=` attributes for one request). Blank is the only correct default.
      sheet.open();
      await settle(fixture);

      expect(asTestable(fixture).model().occurredAt).toBe("");
    });
  });

  describe("occurredAt on edit", () => {
    it("hydrates the field from the link's occurredAt, never from its created", async () => {
      // `makeLink()` has created 08:00:00Z and occurredAt 08:30:00 — a mix-up would show 08:00.
      sheet.openEdit(makeLink());
      await settle(fixture);

      const component = asTestable(fixture);
      expect(component.model().occurredAt).toBe("2026-08-01T08:30");
      expect(component.model().occurredAt).not.toContain("Z");
    });

    it("hydrates an empty (unset) field when the host query does not select occurredAt", async () => {
      // Structural-optionality, same rule as the tag lists: an absent field renders `""` and
      // stays usable rather than showing Invalid Date.
      sheet.openEdit(makeLink({ occurredAt: undefined }));
      await settle(fixture);

      expect(asTestable(fixture).model().occurredAt).toBe("");
    });

    it("round-trips the event time untouched when the rider saves without editing it", async () => {
      sheet.openEdit(makeLink());
      await settle(fixture);
      const component = asTestable(fixture);

      await component.submit();

      const [, vars] = requestMock.mock.calls[0];
      expect(vars.input.occurredAt).toBe("2026-08-01T08:30:00");
      // The sub-minute precision the control cannot hold must not leak in either.
      expect(vars.input.occurredAt).not.toContain(".");
    });

    it("sends an explicit null when the rider CLEARS the field — the deliberate reset to report time", async () => {
      // ⚠️ THE tri-state case, and the one most likely to be "fixed" into a bug: `null` on
      // update means "reset the event time to link.created", which is exactly what a rider
      // clearing the box is saying ("it actually happened when I reported it"). Coercing this
      // to `undefined`/omitted would make "cleared" unreachable and silently un-clearable.
      sheet.openEdit(makeLink());
      await settle(fixture);
      const component = asTestable(fixture);
      component.model.update((model) => ({ ...model, occurredAt: "" }));

      await component.submit();

      const [, vars] = requestMock.mock.calls[0];
      // Presence is asserted separately on purpose: with `strictNullChecks` OFF an omitted key
      // and an explicit `null` both read as `undefined`/`null`-ish through loose access, so the
      // `toHaveProperty` check is what actually pins "the key IS on the wire".
      expect(vars.input).toHaveProperty("occurredAt");
      expect(vars.input.occurredAt).toBeNull();
    });

    it("sends a corrected event time when the rider moves the clock", async () => {
      sheet.openEdit(makeLink());
      await settle(fixture);
      const component = asTestable(fixture);
      component.model.update((model) => ({ ...model, occurredAt: "2026-07-31T21:15" }));

      await component.submit();

      const [, vars] = requestMock.mock.calls[0];
      expect(vars.input.occurredAt).toBe("2026-07-31T21:15:00");
    });
  });

  it("resets the datetime field on clear so an edited event time cannot leak into a new submission", async () => {
    // Edit → clear (the sheet's footer "Clear form") → create must start from an EMPTY box, not
    // from the row that was being edited.
    sheet.openEdit(makeLink());
    await settle(fixture);
    const component = asTestable(fixture);
    expect(component.model().occurredAt).toBe("2026-08-01T08:30");

    component.clear();

    expect(component.model().occurredAt).toBe("");

    // Re-open in create mode and re-fill the (now blank) required URL — the datetime must stay
    // empty, which is what keeps the edited row's event time off the new submission's payload.
    sheet.open();
    await settle(fixture);
    component.model.set(filledModel());
    await component.submit();
    const [, vars] = requestMock.mock.calls[0];
    expect(vars.input).not.toHaveProperty("occurredAt");
  });

  describe("tags", () => {
    // TR-102 (id 5) runs on the Kelana Jaya Line (id 8), and `makeLink()` tags it with KTM1 (id 4)
    // only: the shape an older row, or a line unticked after its vehicle was picked, leaves behind.
    const TAGGED_REFERENCE = {
      data: {
        lines: [
          {
            id: "4",
            code: "KTM1",
            displayName: "KTM Komuter Line 1",
            vehicleTypes: [
              { id: "t4", displayName: "EMU", vehicles: [{ id: "7", identificationNo: "TR-201" }] },
            ],
          },
          {
            id: "8",
            code: "KJL",
            displayName: "Kelana Jaya Line",
            vehicleTypes: [
              {
                id: "t8",
                displayName: "Train",
                vehicles: [{ id: "5", identificationNo: "TR-102" }],
              },
            ],
          },
        ],
        stations: [{ id: "6", displayName: "KL Sentral", lines: [{ id: "8", code: "KJL" }] }],
        calendarIncidentCategories: [{ id: "C1", name: "Just Reporting" }],
      },
    };

    /** Label text and checked state of each option in the multi-select with this heading. */
    function options(heading: string): Array<{ label: string; checked: boolean }> {
      const select = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll("app-asset-multi-select"),
      ).find((element) => element.textContent?.trim().startsWith(heading));
      if (!select) throw new Error(`${heading} multi-select not rendered`);
      return Array.from(select.querySelectorAll("label")).map((label) => ({
        label: label.querySelector("span")?.textContent?.trim() ?? "",
        checked: label.querySelector<HTMLInputElement>("input")?.checked ?? false,
      }));
    }

    it("keeps a tagged vehicle whose line is not tagged listed and ticked, so it can be removed", async () => {
      asTestable(fixture).referenceResource.reload();
      fixture.detectChanges();
      httpMock.expectOne((r) => r.method === "POST").flush(TAGGED_REFERENCE);
      sheet.openEdit(makeLink());
      await settle(fixture);
      fixture.detectChanges();

      // Ticked options float to the top of this form's lists.
      expect(options("Vehicles")).toEqual([
        { label: "TR-102", checked: true },
        { label: "TR-201", checked: false },
      ]);
      // Stations are never narrowed by line, so a tagged station on another line stays listed too.
      expect(options("Stations")).toEqual([{ label: "KL Sentral", checked: true }]);
    });
  });

  describe("when created lazily by the sheet", () => {
    // The sheet creates this form only once it opens, and the form is what starts the app's
    // reference read. The outer beforeEach already did and answered it, so start over with a new
    // module (and so a new reference store): the form built here is the cold first open.
    beforeEach(async () => {
      TestBed.resetTestingModule();
      await configureTestingModule();
      sheet = TestBed.inject(LinkSheetService);
      httpMock = TestBed.inject(HttpTestingController);
    });

    function createLate(): { late: ComponentFixture<LinkFormComponent>; read: TestRequest } {
      const late = TestBed.createComponent(LinkFormComponent);
      late.detectChanges();
      return { late, read: httpMock.expectOne((r) => r.method === "POST") };
    }

    it("moves focus to its first control when created with the sheet already open", async () => {
      // Cold first open: the sheet's focus trap captured focus before the deferred form existed
      // (onto the footer), and nothing else would ever move it into the form.
      const footer = document.body.appendChild(document.createElement("button"));
      footer.focus();
      sheet.open();

      const { late, read } = createLate();
      read.flush(REFERENCE);
      await late.whenStable();

      const first = (late.nativeElement as HTMLElement).querySelector(
        "input,select,textarea,button",
      );
      expect(first).not.toBeNull();
      expect(document.activeElement).toBe(first);
      footer.remove();
    });

    it("leaves focus alone when created while the sheet is closed", async () => {
      const outside = document.body.appendChild(document.createElement("button"));
      outside.focus();

      const { late, read } = createLate();
      read.flush(REFERENCE);
      await late.whenStable();

      expect(document.activeElement).toBe(outside);
      outside.remove();
    });

    it("reports the reference read as loading until it answers, so Submit can wait for the defaults", async () => {
      const { late, read } = createLate();
      expect(late.componentInstance.isReferenceLoading()).toBe(true);

      read.flush(REFERENCE);
      await late.whenStable();

      expect(late.componentInstance.isReferenceLoading()).toBe(false);
    });

    it("does not hold an edit back on the reference read, which it never needs", () => {
      sheet.openEdit(makeLink());
      const { late, read } = createLate();

      expect(late.componentInstance.isReferenceLoading()).toBe(false);
      read.flush(REFERENCE);
    });

    // The held category is set before any option exists, the case a first open produces.
    describe("the category dropdown", () => {
      const CATEGORIES = [
        { id: "C1", name: "Just Reporting" },
        { id: "9", name: "Signal" },
      ];

      function categorySelect(late: ComponentFixture<LinkFormComponent>) {
        const select = (late.nativeElement as HTMLElement).querySelector("select")!;
        return {
          value: select.value,
          text: select.selectedOptions[0]?.textContent?.trim(),
        };
      }

      async function answered(categories = CATEGORIES) {
        const { late, read } = createLate();
        read.flush({ data: { ...REFERENCE.data, calendarIncidentCategories: categories } });
        await late.whenStable();
        return late;
      }

      /** The categoryIds the last mutation sent. */
      function sentCategoryIds(): unknown {
        return requestMock.mock.calls.at(-1)?.[1].input.categoryIds;
      }

      it("shows and sends the edited row's category, not the first one", async () => {
        sheet.openEdit(makeLink());
        const late = await answered();

        expect(categorySelect(late)).toEqual({ value: "9", text: "Signal" });
        await asTestable(late).submit();
        expect(sentCategoryIds()).toEqual(["9"]);
      });

      const BOTH = [
        { id: "9", name: "Signal" },
        { id: "C1", name: "Just Reporting" },
      ];

      // The dropdown shows one of a row's categories: a save must not drop the others.
      it("keeps every category of the row while the shown one is not changed", async () => {
        sheet.openEdit(makeLink({ categories: BOTH }));
        const late = await answered();

        await asTestable(late).submit();

        expect(sentCategoryIds()).toEqual(["9", "C1"]);
      });

      it("does not carry a row's categories into the next new link", async () => {
        sheet.openEdit(makeLink({ categories: [BOTH[1], BOTH[0]] }));
        const late = await answered();

        asTestable(late).clear();
        asTestable(late).model.set(filledModel());
        await asTestable(late).submit();

        expect(sentCategoryIds()).toEqual(["C1"]);
      });

      it("shows a placeholder for a row without a category, and sends none", async () => {
        sheet.openEdit(makeLink({ categories: [] }));
        const late = await answered();

        expect(categorySelect(late)).toEqual({ value: "", text: "Select a category" });
        await asTestable(late).submit();
        expect(sentCategoryIds()).toEqual([]);
      });

      it("shows a placeholder, and sends none, when there is no Just Reporting", async () => {
        sheet.open();
        const late = await answered([{ id: "9", name: "Signal" }]);

        expect(categorySelect(late)).toEqual({ value: "", text: "Select a category" });
        asTestable(late).model.set(filledModel());
        await asTestable(late).submit();
        expect(sentCategoryIds()).toEqual([]);
      });

      it("never shows another category over one the list does not hold", async () => {
        sheet.openEdit(makeLink({ categories: [{ id: "77", name: "Retired" }] }));
        const late = await answered();

        expect(categorySelect(late)).toEqual({
          value: "77",
          text: "Current category (not listed)",
        });
        await asTestable(late).submit();
        expect(sentCategoryIds()).toEqual(["77"]);
      });

      it("keeps the loading and empty states", async () => {
        sheet.open();
        const { late, read } = createLate();
        expect(categorySelect(late).text).toBe("Loading…");

        read.flush({ data: { ...REFERENCE.data, calendarIncidentCategories: [] } });
        await late.whenStable();

        expect(categorySelect(late).text).toBe("No categories available.");
      });
    });
  });

  function makeLink(overrides: Partial<ReturnType<typeof makeLinkBase>> = {}) {
    return { ...makeLinkBase(), ...overrides };
  }

  function makeLinkBase() {
    return {
      id: "link-1",
      url: "https://x.com/prasarana/status/2",
      title: "Delays on KTM",
      created: "2026-08-01T08:00:00Z",
      // Deliberately NOT the same clock as `created`: the event happened 30 minutes after the
      // report, which is what makes "hydrates from occurredAt, not created" observable at all.
      // Naive local, no offset — the backend's actual wire shape (USE_TZ = False).
      occurredAt: "2026-08-01T08:30:00",
      completed: true,
      status: "LIVE" as const,
      voteScore: 0,
      userVote: 0,
      voteBreakdown: { upvotes: 0, downvotes: 0 },
      lines: [{ id: "4", code: "KTM1", displayName: "KTM Komuter Line 1" }],
      vehicles: [{ id: "5", identificationNo: "TR-102" }],
      stations: [{ id: "6", displayName: "KL Sentral" }],
      user: { shortId: "abc12345", nickname: "" },
      categories: [{ id: "9", name: "Signal" }],
    };
  }
});
