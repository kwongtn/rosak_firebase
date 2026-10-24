import {
  Component,
  InjectionToken,
  inject,
  input,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  NavigationEnd,
  RouteReuseStrategy,
  Router,
  Routes,
  provideRouter,
  withComponentInputBinding,
} from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { Subject } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ReusableRouteStrategy } from "./reusable-route.strategy";
import { revalidateOnReturn, urlPath } from "./revalidate-on-return";
import {
  isSpottingLineRoute,
  lineRouteOf,
} from "../../features/spotting/data/spotting-route-patterns";

function end(url: string): NavigationEnd {
  return new NavigationEnd(1, url, url);
}

describe("revalidate-on-return", () => {
  let events: Subject<NavigationEnd>;
  let reload: Mock<() => void>;

  beforeEach(() => {
    events = new Subject<NavigationEnd>();
    reload = vi.fn<() => void>();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: { events } as unknown as Router },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  function install(): void {
    TestBed.runInInjectionContext(() => {
      revalidateOnReturn(isSpottingLineRoute, () => {
        reload();
      });
    });
  }

  it("strips query parameters and fragments from a URL", () => {
    expect(urlPath("/spotting/X?sort=asc#grid")).toBe("/spotting/X");
    expect(urlPath("/spotting/X#grid")).toBe("/spotting/X");
  });

  it("does not reload on the component's first NavigationEnd", () => {
    install();

    events.next(end("/spotting/X"));

    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads once when navigation returns from outside the route pattern", () => {
    install();

    events.next(end("/spotting/X"));
    events.next(end("/home"));
    events.next(end("/spotting/X"));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload for a same-pattern param change", () => {
    install();

    events.next(end("/spotting/X"));
    events.next(end("/spotting/Y"));

    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload for a query-only change", () => {
    install();

    events.next(end("/spotting/X?sort=asc"));
    events.next(end("/spotting/X?sort=desc"));

    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads only the retained page whose own route is re-entered", () => {
    // Two retained pages of one kind (two lines). Both stay subscribed while detached, so both hear
    // every navigation; a pattern that accepts any line would reload them both.
    const reloadA = vi.fn<() => void>();
    const reloadB = vi.fn<() => void>();
    TestBed.runInInjectionContext(() => {
      revalidateOnReturn(
        lineRouteOf(() => "A"),
        reloadA,
      );
    });
    events.next(end("/spotting/A"));
    TestBed.runInInjectionContext(() => {
      revalidateOnReturn(
        lineRouteOf(() => "B"),
        reloadB,
      );
    });
    events.next(end("/spotting/B"));
    events.next(end("/home"));

    events.next(end("/spotting/A"));
    expect(reloadA).toHaveBeenCalledTimes(1);
    expect(reloadB).not.toHaveBeenCalled();

    events.next(end("/home"));
    events.next(end("/spotting/B"));
    expect(reloadA).toHaveBeenCalledTimes(1);
    expect(reloadB).toHaveBeenCalledTimes(1);
  });

  it("does not read a page's own move to another line as a return", () => {
    // One page instance follows `lineId` from A to B (the router reuses it for the same route
    // config). It applies the new input just AFTER the move's NavigationEnd, which the real-router
    // spec below pins, so the move event still sees A and the next event already sees B.
    const lineId = signal("A");
    TestBed.runInInjectionContext(() => {
      revalidateOnReturn(lineRouteOf(lineId), () => {
        reload();
      });
    });

    events.next(end("/spotting/A"));
    events.next(end("/spotting/B"));
    lineId.set("B");
    events.next(end("/spotting/B?sort=desc"));
    expect(reload).not.toHaveBeenCalled();

    events.next(end("/home"));
    events.next(end("/spotting/B"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes when the owning injection context is destroyed", () => {
    install();

    events.next(end("/spotting/X"));
    events.next(end("/home"));
    events.next(end("/spotting/X"));
    expect(reload).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    events.next(end("/home"));
    events.next(end("/spotting/X"));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});

const RELOADED = new InjectionToken<string[]>("lines whose page reloaded");

/** A routed page like the spotting pages: a `lineId` route input and an instance-aware predicate. */
@Component({ template: "" })
class LinePage {
  readonly lineId = input.required<string>();
  constructor() {
    const reloaded = inject(RELOADED);
    revalidateOnReturn(lineRouteOf(this.lineId), () => {
      reloaded.push(this.lineId());
    });
  }
}

@Component({ template: "" })
class HomePage {}

const ROUTES: Routes = [
  { path: "spotting/:lineId", component: LinePage, data: { reuse: true } },
  { path: "home", component: HomePage },
];

describe("revalidate-on-return with the real router", () => {
  let reloaded: string[];
  let harness: RouterTestingHarness;

  async function visit(...urls: string[]): Promise<void> {
    for (const url of urls) {
      await harness.navigateByUrl(url);
    }
  }

  beforeEach(async () => {
    reloaded = [];
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: RouteReuseStrategy, useClass: ReusableRouteStrategy },
        { provide: RELOADED, useValue: reloaded },
        provideRouter(ROUTES, withComponentInputBinding()),
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it("reloads only the retained page whose line is shown again, not every retained page", async () => {
    // Lines 4 and 6 each leave a detached page that still hears every navigation.
    await visit("/spotting/4", "/home", "/spotting/6", "/home");
    expect(reloaded).toEqual([]);

    await visit("/spotting/6");
    expect(reloaded).toEqual(["6"]);

    await visit("/home", "/spotting/4");
    expect(reloaded).toEqual(["6", "4"]);
  });

  it("does not read a page's move to another line, or its query change, as a return", async () => {
    // Same route config, so the router keeps this one page and gives it line 6 after the event.
    await visit("/spotting/4", "/spotting/6", "/spotting/6?sort=desc");
    expect(reloaded).toEqual([]);

    await visit("/home", "/spotting/6");
    expect(reloaded).toEqual(["6"]);
  });
});
