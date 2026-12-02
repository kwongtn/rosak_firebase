import { Component, PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { injectIsDesktopLayout } from "./desktop-layout";

@Component({ selector: "app-desktop-layout-probe", template: "" })
class ProbeComponent {
  readonly isDesktop = injectIsDesktopLayout();
}

/**
 * A `matchMedia` stand-in whose answer the test flips, calling the `change` listeners the way the
 * browser does. jsdom has no `matchMedia`, so a spec that needs one stubs it per test and restores
 * it in `afterEach` (a permanent stub would leak into every later file of the worker).
 */
function stubMatchMedia(initialMatches: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    matches: initialMatches,
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  };
  const matchMedia = vi.fn().mockReturnValue(list);
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    matchMedia,
    list,
    listenerCount: () => listeners.size,
    flip(matches: boolean) {
      list.matches = matches;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

describe("injectIsDesktopLayout", () => {
  function create(platform: "browser" | "server" = "browser"): ComponentFixture<ProbeComponent> {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: platform }],
    });
    return TestBed.createComponent(ProbeComponent);
  }

  /** `afterNextRender` runs after one full cycle: detect, settle, detect. */
  async function render(fixture: ComponentFixture<ProbeComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is unmeasured (null) until the first render has happened, and does not touch the window before", async () => {
    const media = stubMatchMedia(true);
    const fixture = create();

    expect(fixture.componentInstance.isDesktop()).toBeNull();
    expect(media.matchMedia).not.toHaveBeenCalled();
    await render(fixture);

    expect(fixture.componentInstance.isDesktop()).toBe(true);
  });

  it("reads Tailwind's sm breakpoint in rem, so the CSS classes and the signal change together", async () => {
    const media = stubMatchMedia(true);

    await render(create());

    expect(media.matchMedia).toHaveBeenCalledWith("(min-width: 40rem)");
  });

  it("reads false below the breakpoint", async () => {
    stubMatchMedia(false);
    const fixture = create();

    await render(fixture);

    expect(fixture.componentInstance.isDesktop()).toBe(false);
  });

  it("follows the viewport across the breakpoint", async () => {
    const media = stubMatchMedia(false);
    const fixture = create();
    await render(fixture);

    media.flip(true);
    expect(fixture.componentInstance.isDesktop()).toBe(true);
    media.flip(false);
    expect(fixture.componentInstance.isDesktop()).toBe(false);
  });

  it("stops listening when the component is destroyed", async () => {
    const media = stubMatchMedia(true);
    const fixture = create();
    await render(fixture);
    expect(media.listenerCount()).toBe(1);

    fixture.destroy();

    expect(media.listenerCount()).toBe(0);
    expect(media.list.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("stays unmeasured on the server and never touches matchMedia", async () => {
    const media = stubMatchMedia(true);
    const fixture = create("server");

    await render(fixture);

    expect(fixture.componentInstance.isDesktop()).toBeNull();
    expect(media.matchMedia).not.toHaveBeenCalled();
  });

  it("stays unmeasured in a browser without matchMedia", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const fixture = create();

    await render(fixture);

    expect(fixture.componentInstance.isDesktop()).toBeNull();
  });
});
