import { HttpClient } from "@angular/common/http";
import { Component, PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { HlmCardImports } from "../../../ui/card/card";
import { StatusCardComponent } from "./status-card.component";

@Component({ selector: "app-layer-checklist", template: "" })
class ChecklistStub {
  /** How many checklists the card has built, dropped ones included. */
  static built = 0;

  constructor() {
    ChecklistStub.built += 1;
  }
}

@Component({ selector: "app-layer-apply-bar", template: "" })
class ApplyBarStub {}

@Component({ selector: "app-status-card-skeleton", template: "" })
class SkeletonStub {}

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

describe("StatusCardComponent", () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StatusCardComponent],
      providers: [provideZonelessChangeDetection(), { provide: HttpClient, useValue: {} }],
    })
      .overrideComponent(StatusCardComponent, {
        set: { imports: [ChecklistStub, ApplyBarStub, SkeletonStub, ...HlmCardImports] },
      })
      .compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    ChecklistStub.built = 0;
  });

  function create(): ComponentFixture<StatusCardComponent> {
    return TestBed.createComponent(StatusCardComponent);
  }

  /** `afterNextRender` measures the viewport after one full cycle: detect, settle, detect. */
  async function settle(fixture: ComponentFixture<StatusCardComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const checklist = (fixture: ComponentFixture<StatusCardComponent>) =>
    fixture.nativeElement.querySelector("app-layer-checklist");

  it("builds the layer UI on a desktop viewport", async () => {
    stubMatchMedia(true);
    const fixture = create();

    await settle(fixture);

    expect(checklist(fixture)).not.toBeNull();
  });

  it("builds nothing on a phone viewport, so no hidden checklist keeps re-rendering", async () => {
    stubMatchMedia(false);
    const fixture = create();

    await settle(fixture);

    expect(checklist(fixture)).toBeNull();
    expect(fixture.nativeElement.querySelector("[hlmcard]")).toBeNull();
  });

  it("builds the card in the first render, whatever the viewport, and drops it once measured", async () => {
    // The server cannot know the width, so the first client render has to match its HTML.
    stubMatchMedia(false);
    const fixture = create();

    await settle(fixture);

    expect(ChecklistStub.built).toBe(1);
    expect(checklist(fixture)).toBeNull();
  });

  it("builds the card on the server, whatever the viewport", async () => {
    TestBed.overrideProvider(PLATFORM_ID, { useValue: "server" });
    stubMatchMedia(false);
    const fixture = create();

    await settle(fixture);

    expect(checklist(fixture)).not.toBeNull();
  });

  it("builds the card where the viewport cannot be measured", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const fixture = create();

    await settle(fixture);

    expect(checklist(fixture)).not.toBeNull();
  });

  it("builds and drops the card as the viewport crosses the breakpoint", async () => {
    const media = stubMatchMedia(false);
    const fixture = create();
    await settle(fixture);
    expect(checklist(fixture)).toBeNull();

    media.flip(true);
    fixture.detectChanges();
    expect(checklist(fixture)).not.toBeNull();

    media.flip(false);
    fixture.detectChanges();
    expect(checklist(fixture)).toBeNull();
  });
});
