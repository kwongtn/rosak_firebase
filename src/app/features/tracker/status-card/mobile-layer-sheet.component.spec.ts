import { Component, PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { MobileLayerSheetComponent } from "./mobile-layer-sheet.component";

@Component({ selector: "app-layer-checklist", template: "" })
class ChecklistStub {}

@Component({ selector: "app-layer-apply-bar", template: "" })
class ApplyBarStub {}

/** A `matchMedia` stand-in whose answer the test flips, calling the `change` listeners. */
function stubMatchMedia(initialMatches: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    matches: initialMatches,
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  };
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(list));
  return {
    flip(matches: boolean) {
      list.matches = matches;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

describe("MobileLayerSheetComponent", () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MobileLayerSheetComponent],
      providers: [provideZonelessChangeDetection()],
    })
      .overrideComponent(MobileLayerSheetComponent, {
        set: { imports: [ChecklistStub, ApplyBarStub] },
      })
      .compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function create(): ComponentFixture<MobileLayerSheetComponent> {
    return TestBed.createComponent(MobileLayerSheetComponent);
  }

  /** `afterNextRender` measures the viewport after one full cycle: detect, settle, detect. */
  async function settle(fixture: ComponentFixture<MobileLayerSheetComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const bar = (fixture: ComponentFixture<MobileLayerSheetComponent>) =>
    fixture.nativeElement.querySelector("button[aria-expanded]");

  it("builds the bottom sheet on a phone viewport", async () => {
    stubMatchMedia(false);
    const fixture = create();

    await settle(fixture);

    expect(bar(fixture)).not.toBeNull();
  });

  it("builds nothing on a desktop viewport, where the card is the layer UI", async () => {
    stubMatchMedia(true);
    const fixture = create();

    await settle(fixture);

    expect(bar(fixture)).toBeNull();
  });

  it("builds the sheet on the server, whatever the viewport", async () => {
    // The server cannot know the width, so its HTML holds both hosts and the client's first render
    // has to match it.
    TestBed.overrideProvider(PLATFORM_ID, { useValue: "server" });
    stubMatchMedia(true);
    const fixture = create();

    await settle(fixture);

    expect(bar(fixture)).not.toBeNull();
  });

  it("builds the sheet where the viewport cannot be measured", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const fixture = create();

    await settle(fixture);

    expect(bar(fixture)).not.toBeNull();
  });

  it("shows the checklist only once the sheet is expanded", async () => {
    stubMatchMedia(false);
    const fixture = create();
    await settle(fixture);
    expect(fixture.nativeElement.querySelector("app-layer-checklist")).toBeNull();

    bar(fixture).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector("app-layer-checklist")).not.toBeNull();
  });

  it("holds what the page projects above its bar, until the sheet opens", async () => {
    stubMatchMedia(false);
    @Component({
      imports: [MobileLayerSheetComponent],
      template: `<app-mobile-layer-sheet><p id="projected">credit</p></app-mobile-layer-sheet>`,
    })
    class Host {}
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const projected = fixture.nativeElement.querySelector("#projected");
    expect(projected.parentElement.className).toContain("bottom-full");
    expect(
      projected.parentElement.parentElement.querySelector("button[aria-expanded]"),
    ).not.toBeNull();

    fixture.nativeElement.querySelector("button[aria-expanded]").click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("#projected")).toBeNull();
  });

  it("builds and drops the sheet as the viewport crosses the breakpoint", async () => {
    const media = stubMatchMedia(false);
    const fixture = create();
    await settle(fixture);
    expect(bar(fixture)).not.toBeNull();

    media.flip(true);
    fixture.detectChanges();
    expect(bar(fixture)).toBeNull();

    media.flip(false);
    fixture.detectChanges();
    expect(bar(fixture)).not.toBeNull();
  });
});
