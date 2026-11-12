import { type WritableSignal, PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AD_DISCLOSURE } from "../../core/ads/ads.config";
import {
  type AdFillState,
  AdSlotComponent,
  isAdPreviewEnabled,
  mapAdStatus,
} from "./ad-slot.component";

describe("isAdPreviewEnabled", () => {
  it("is true when ?adpreview=1 is present", () => {
    expect(isAdPreviewEnabled("?adpreview=1")).toBe(true);
  });

  it("is true when the param appears alongside others", () => {
    expect(isAdPreviewEnabled("?foo=bar&adpreview=1&baz=qux")).toBe(true);
  });

  it("is false when the param is absent", () => {
    expect(isAdPreviewEnabled("")).toBe(false);
    expect(isAdPreviewEnabled("?foo=bar")).toBe(false);
  });
});

describe("mapAdStatus", () => {
  it('maps "filled" to filled', () => {
    expect(mapAdStatus("filled")).toBe("filled");
  });

  it('maps "unfilled" to unfilled', () => {
    expect(mapAdStatus("unfilled")).toBe("unfilled");
  });

  it("maps anything else to pending", () => {
    expect(mapAdStatus(null)).toBe("pending");
    expect(mapAdStatus(undefined)).toBe("pending");
    expect(mapAdStatus("weird")).toBe("pending");
    expect(mapAdStatus("")).toBe("pending");
  });
});

/**
 * jsdom ships neither observer; the component constructs both browser-side inside
 * `afterNextRender`, so they must exist before the first fixture render.
 */
class FakeObserver {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}

/**
 * jsdom ships no `matchMedia`; `InfoPopover` probes it in `afterNextRender` to decide hover vs tap,
 * so a test must stub it before the first render. Unstubbed → the safe "no hover" tap default.
 */
function stubMatchMedia(matches: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/** A `MutationObserver` stand-in that keeps its callback, so a spec can replay AdSense's status
 * write the way the browser would report it. */
class CapturingMutationObserver extends FakeObserver {
  static callback: MutationCallback | undefined;
  constructor(callback: MutationCallback) {
    super();
    CapturingMutationObserver.callback = callback;
  }
}

/** Writes `data-ad-status` on the unit's `<ins>` as AdSense does, and replays the mutation. */
function reportStatus(fixture: ComponentFixture<AdSlotComponent>, status: string): void {
  const ins = (fixture.nativeElement as HTMLElement).querySelector("ins");
  if (!ins || !CapturingMutationObserver.callback) throw new Error("unit not mounted");
  ins.setAttribute("data-ad-status", status);
  CapturingMutationObserver.callback(
    [{ target: ins } as unknown as MutationRecord],
    {} as MutationObserver,
  );
  fixture.detectChanges();
}

interface SlotInputs {
  slotId?: string;
  label?: string;
  placeholder?: boolean;
}

/** Creates the slot with its inputs, before any change detection. */
function createSlot(inputs: SlotInputs = {}): ComponentFixture<AdSlotComponent> {
  const fixture = TestBed.createComponent(AdSlotComponent);
  fixture.componentRef.setInput("slotId", inputs.slotId);
  fixture.componentRef.setInput("label", inputs.label);
  fixture.componentRef.setInput("placeholder", inputs.placeholder ?? false);
  fixture.componentRef.setInput("minHeightPx", 250);
  return fixture;
}

/** Renders the slot through one full client cycle: `afterNextRender` flips `render` only after
 * the first pass, so detect → settle → detect before any assertion. */
async function renderSlot(inputs: SlotInputs = {}): Promise<ComponentFixture<AdSlotComponent>> {
  const fixture = createSlot(inputs);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function wrapperOf(fixture: ComponentFixture<AdSlotComponent>): HTMLElement | null {
  return (fixture.nativeElement as HTMLElement).querySelector("div");
}

function setFillState(fixture: ComponentFixture<AdSlotComponent>, state: AdFillState): void {
  (
    fixture.componentInstance as unknown as { fillState: WritableSignal<AdFillState> }
  ).fillState.set(state);
  fixture.detectChanges();
}

describe("AdSlotComponent (client)", () => {
  beforeEach(async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.stubGlobal("MutationObserver", FakeObserver);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AdSlotComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders zero DOM footprint when unconfigured (no slotId, placeholder off)", async () => {
    const fixture = await renderSlot();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.children.length).toBe(0);
    expect(host.querySelector("div")).toBeNull();
  });

  it("always shows the dashed QA placeholder box while pending (regression lock)", async () => {
    const fixture = await renderSlot({ placeholder: true });

    const wrapper = wrapperOf(fixture);
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains("invisible")).toBe(false);
    expect(wrapper?.classList.contains("hidden")).toBe(false);
    expect(wrapper?.classList.contains("border-border/60")).toBe(true);
    expect(wrapper?.classList.contains("bg-background")).toBe(true);
    expect(wrapper?.classList.contains("border")).toBe(true);
    expect(wrapper?.querySelector(".border-dashed")).not.toBeNull();
  });

  it("shows the QA box for ?adpreview=1 only after the first render, and pushes no ad", async () => {
    const original = window.location.href;
    window.history.replaceState(null, "", "?adpreview=1");
    try {
      const fixture = createSlot({ slotId: "3724291191" });
      const slot = fixture.componentInstance as unknown as { isPlaceholder(): boolean };

      // The first pass is what the server rendered, and the server cannot see the query: hydrating
      // the QA box into that block would fail (NG0500).
      expect(slot.isPlaceholder()).toBe(false);

      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(slot.isPlaceholder()).toBe(true);
      const wrapper = wrapperOf(fixture);
      expect(wrapper?.classList.contains("invisible")).toBe(false);
      expect(wrapper?.querySelector(".border-dashed")?.textContent?.trim()).toBe("3724291191");
      expect(wrapper?.querySelector("ins")).toBeNull();
    } finally {
      window.history.replaceState(null, "", original);
    }
  });

  it("keeps a real slot invisible and unlabeled while pending", async () => {
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });

    const wrapper = wrapperOf(fixture);
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains("invisible")).toBe(true);
    expect(wrapper?.classList.contains("hidden")).toBe(false);
    expect(wrapper?.classList.contains("border")).toBe(false);
    expect(wrapper?.querySelector(".adsbygoogle")).not.toBeNull();
    expect(wrapper?.textContent).not.toContain("Advertisement");
  });

  it("reveals chrome and the label caption once the unit fills", async () => {
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });

    setFillState(fixture, "filled");

    const wrapper = wrapperOf(fixture);
    expect(wrapper?.classList.contains("invisible")).toBe(false);
    expect(wrapper?.classList.contains("hidden")).toBe(false);
    expect(wrapper?.classList.contains("border-border/60")).toBe(true);
    expect(wrapper?.classList.contains("bg-background")).toBe(true);
    expect(wrapper?.classList.contains("border")).toBe(true);
    expect(wrapper?.textContent).toContain("Advertisement");
  });

  it("keeps an unfilled unit's space while it is on screen, so nothing the reader sees moves", async () => {
    vi.stubGlobal("MutationObserver", CapturingMutationObserver);
    const fixture = await renderSlot({ slotId: "3724291191" });

    reportStatus(fixture, "unfilled");

    const wrapper = wrapperOf(fixture);
    expect(wrapper?.classList.contains("hidden")).toBe(false);
    expect(wrapper?.classList.contains("invisible")).toBe(true);
    expect(wrapper?.style.height).toBe("250px");
  });

  it("collapses an unfilled unit that is below the viewport", async () => {
    vi.stubGlobal("MutationObserver", CapturingMutationObserver);
    const fixture = await renderSlot({ slotId: "3724291191" });
    const host = fixture.nativeElement as HTMLElement;
    const rect = vi
      .spyOn(host, "getBoundingClientRect")
      .mockReturnValue({ top: window.innerHeight + 1 } as DOMRect);

    reportStatus(fixture, "unfilled");
    rect.mockRestore();

    expect(wrapperOf(fixture)?.classList.contains("hidden")).toBe(true);
  });

  it("shows a collapsed unit again if AdSense reports it filled afterwards", async () => {
    vi.stubGlobal("MutationObserver", CapturingMutationObserver);
    const fixture = await renderSlot({ slotId: "3724291191" });
    const host = fixture.nativeElement as HTMLElement;
    const rect = vi
      .spyOn(host, "getBoundingClientRect")
      .mockReturnValue({ top: window.innerHeight + 1 } as DOMRect);
    reportStatus(fixture, "unfilled");
    rect.mockRestore();
    expect(wrapperOf(fixture)?.classList.contains("hidden")).toBe(true);

    reportStatus(fixture, "filled");

    expect(wrapperOf(fixture)?.classList.contains("hidden")).toBe(false);
    expect(wrapperOf(fixture)?.classList.contains("invisible")).toBe(false);
  });

  it("caps the reserved block at minHeightPx with overflow-hidden regardless of fill state", async () => {
    const fixture = await renderSlot({ slotId: "3724291191" });
    const states: AdFillState[] = ["pending", "filled", "unfilled"];

    for (const state of states) {
      setFillState(fixture, state);

      const wrapper = wrapperOf(fixture);
      expect(wrapper).not.toBeNull();
      expect(wrapper?.style.height).toBe("250px");
      expect(wrapper?.classList.contains("overflow-hidden")).toBe(true);
    }
  });
});

describe("AdSlotComponent disclosure tooltip", () => {
  beforeEach(async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.stubGlobal("MutationObserver", FakeObserver);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AdSlotComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function triggerOf(fixture: ComponentFixture<AdSlotComponent>): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      "app-info-popover button",
    );
  }

  function panelOf(fixture: ComponentFixture<AdSlotComponent>): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="ad-disclosure-popover"]',
    );
  }

  function popoverHostOf(fixture: ComponentFixture<AdSlotComponent>): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>("app-info-popover");
  }

  it("turns the disclosure caption into an info trigger carrying the ad explanation", async () => {
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });
    setFillState(fixture, "filled");

    const trigger = triggerOf(fixture);
    expect(trigger?.getAttribute("aria-label")).toBe("What is Advertisement?");
    expect(trigger?.textContent).toContain("Advertisement");
    expect(panelOf(fixture)).toBeNull();
  });

  it("keeps the trigger to the caption pill, not the whole row: glyph trails the text, pill padded", async () => {
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });
    setFillState(fixture, "filled");

    // Hover is tracked on the popover host, so the host must shrink-wrap the caption: a stretched
    // flex child would make the entire row above the creative a hover hotspot.
    const popoverHost = popoverHostOf(fixture);
    expect(popoverHost?.classList.contains("self-center")).toBe(true);
    expect(popoverHost?.classList.contains("justify-center")).toBe(false);

    const trigger = triggerOf(fixture);
    const glyph = trigger?.querySelector('span[aria-hidden="true"]');
    expect(glyph).not.toBeNull();
    // "ADVERTISEMENT ⓘ" — the glyph trails the caption text.
    const label = Array.from(trigger?.children ?? []).find((child) => child !== glyph);
    expect(label?.textContent?.trim()).toBe("Advertisement");
    expect(label!.compareDocumentPosition(glyph!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    // Padded, so the whole pill is a comfortable target.
    expect(trigger?.classList.contains("px-2")).toBe(true);
    expect(trigger?.classList.contains("py-0.5")).toBe(true);
  });

  it("opens on hover on a hover-capable device", async () => {
    stubMatchMedia(true);
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });
    setFillState(fixture, "filled");

    popoverHostOf(fixture)?.dispatchEvent(new MouseEvent("mouseenter"));
    fixture.detectChanges();

    const panel = panelOf(fixture);
    expect(panel?.getAttribute("role")).toBe("tooltip");
    expect(panel?.textContent).toContain(AD_DISCLOSURE.body);
    // Centered, not edge-anchored: the panel lives inside the unit's overflow-hidden block.
    expect(panel?.classList.contains("left-1/2")).toBe(true);
    expect(panel?.classList.contains("left-0")).toBe(false);
    expect(panel?.classList.contains("right-0")).toBe(false);
  });

  it("opens on tap where hover is not available", async () => {
    stubMatchMedia(false);
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });
    setFillState(fixture, "filled");

    triggerOf(fixture)?.click();
    fixture.detectChanges();

    expect(panelOf(fixture)?.textContent).toContain(AD_DISCLOSURE.body);
  });

  it("has no disclosure trigger while the unit is still pending (invisible anyway)", async () => {
    const fixture = await renderSlot({ slotId: "3724291191", label: "Advertisement" });

    expect(triggerOf(fixture)).toBeNull();
  });
});

describe("AdSlotComponent (server)", () => {
  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AdSlotComponent],
      providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: "server" }],
    }).compileComponents();
  });

  async function renderOnServer(slotId: string | undefined): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(AdSlotComponent);
    fixture.componentRef.setInput("slotId", slotId);
    fixture.componentRef.setInput("label", "Advertisement");
    fixture.componentRef.setInput("minHeightPx", 250);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it("reserves the unit's exact height in the server HTML, invisible and with no ad markup", async () => {
    const host = await renderOnServer("3724291191");

    // The same empty block the client hydrates, so nothing below it moves when the unit mounts.
    const wrapper = host.querySelector("div");
    expect(wrapper?.style.height).toBe("250px");
    expect(wrapper?.classList.contains("overflow-hidden")).toBe(true);
    expect(wrapper?.classList.contains("invisible")).toBe(true);
    expect(wrapper?.classList.contains("hidden")).toBe(false);
    expect(wrapper?.children.length).toBe(0);
    expect(host.querySelector("ins")).toBeNull();
    expect(host.textContent).not.toContain("Advertisement");
  });

  it("renders nothing on the server for an unconfigured slot", async () => {
    const host = await renderOnServer(undefined);

    expect(host.querySelectorAll("*").length).toBe(0);
  });
});
