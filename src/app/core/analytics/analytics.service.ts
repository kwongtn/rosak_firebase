import { Injectable, afterNextRender, inject } from "@angular/core";
import { ActivatedRouteSnapshot, NavigationEnd, Router } from "@angular/router";
import * as Sentry from "@sentry/angular";
import { filter } from "rxjs";
import { injectIsBrowser } from "../composables/is-browser";
import { environment } from "../../../environments/environment";

/**
 * The longest a permanently busy page may keep Analytics from starting, and the wait in Safari, which
 * has no `requestIdleCallback`.
 */
const IDLE_START_MS = 2000;

/** The parameters of one `page_view` event. */
type PageView = { page_path: string; page_location: string; page_title: string };

/**
 * The route table's pattern for the current page, for `page_path`: `/profile/:id`, not
 * `/profile/<firebase uid>`, and never a query string or fragment. Path routes contribute their
 * configured `path`; the optional-param matcher routes (`/gallery`, `/insiden`, `details`) have no
 * `path`, so their first consumed segment is the literal prefix and any further one is a param.
 */
function routePattern(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let node: ActivatedRouteSnapshot | null = root; node; node = node.firstChild) {
    const { routeConfig: config, url, params } = node;
    if (config?.path) {
      parts.push(config.path);
    } else if (config?.matcher) {
      parts.push(
        ...url.map(({ path }, index) => {
          const name = Object.keys(params).find((key) => params[key] === path);
          return index === 0 || !name ? path : `:${name}`;
        }),
      );
    }
  }
  return `/${parts.join("/")}`;
}

/**
 * Firebase Analytics (GA4 under the hood — `environment.firebase.measurementId` was already
 * provisioned, just never wired up anywhere in this rewrite). Ported from the old app's
 * `@angular/fire/analytics` setup (`provideAnalytics` + `ScreenTrackingService`/
 * `UserTrackingService`), but on the same direct-SDK pattern this app already uses for Firestore
 * (see about.page.ts's own `firebaseApp()`) rather than pulling in `@angular/fire` as a whole
 * second Firebase integration surface just for this.
 *
 * `ScreenTrackingService`'s actual job — turning Angular Router navigations into `page_view`
 * events — is done by hand here, and it is the ONLY source of `page_view`: the SDK's own automatic
 * one is switched off (`send_page_view: false`), because it fires on load with the previous
 * document title and the full URL (query string and profile ids included), and a second, manual
 * event for the same landing would count every visit twice.
 *
 * `page_location` is the origin plus that same route pattern, so campaign parameters in the landing
 * URL (`utm_*`, `gclid`) do not reach GA4 and cannot drive attribution. That is deliberate: keeping
 * ids out of reports came first. If campaigns are ever run, pass those parameters on alone.
 *
 * Instantiated once by the root `App` component. The SDK is not in the first-load bundle: nothing
 * fetches or touches it until the browser is idle after the first render (`afterNextRender`, then
 * `requestIdleCallback`), so the gtag script and the Firebase config call do not compete with
 * bootstrap, and only when the browser can run Analytics at all (`isSupported()`: cookies and
 * IndexedDB on). A navigation that ends before then is queued, and sent in order once the SDK is
 * up, so each one is still logged exactly once. If the SDK cannot be fetched, the failure goes to
 * Sentry and the visit goes unlogged.
 */
@Injectable({ providedIn: "root" })
export class AnalyticsService {
  private readonly isBrowser = injectIsBrowser();
  private readonly router = inject(Router);
  /** Sends one `page_view`; set once the SDK is up. */
  private send: ((view: PageView) => void) | undefined;
  /** The `page_view`s of navigations that ended before the SDK was up, oldest first; `undefined`
   * once the browser turned out not to support Analytics. */
  private queued: PageView[] | undefined = [];

  constructor() {
    if (!this.isBrowser) {
      return;
    }
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      // The router updates `document.title` right AFTER it emits NavigationEnd, in the same task:
      // one microtask later the title is the new page's.
      .subscribe(() => queueMicrotask(() => this.record(this.pageView())));
    afterNextRender(() => {
      const start = () => void this.start();
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(start, { timeout: IDLE_START_MS });
      } else {
        setTimeout(start, IDLE_START_MS);
      }
    });
  }

  private async start(): Promise<void> {
    try {
      // One after the other: two imports at once of a module a spec mocks can hand back the real one.
      const { getApps, initializeApp } = await import("firebase/app");
      const sdk = await import("firebase/analytics");
      if (!(await sdk.isSupported())) {
        this.queued = undefined;
        return;
      }
      const analytics = sdk.initializeAnalytics(
        getApps().length ? getApps()[0] : initializeApp(environment.firebase),
        { config: { send_page_view: false } },
      );
      // Off in development by default — same reasoning the old app's dev environment applied
      // to Sentry before this session's own change to that: local runs shouldn't inflate real
      // usage numbers. Unlike Sentry's dsn, though, there's no matching "the feature silently
      // stops existing" risk here — logEvent() calls are always safe no-ops either way, so this
      // is the one place in this app where dev genuinely should just stay quiet instead.
      sdk.setAnalyticsCollectionEnabled(analytics, environment.production);

      this.send = (view) => sdk.logEvent(analytics, "page_view", view);
      for (const view of this.queued ?? []) {
        this.send(view);
      }
      this.queued = undefined;
    } catch (error: unknown) {
      // Reported here, never rethrown and never sent to the ErrorHandler: an unhandled "Failed to
      // fetch dynamically imported module" would reach NewVersionService, which answers it with an
      // offline or "page couldn't load" toast on a page that rendered fine. The visit goes
      // unlogged and the queue is dropped, like the browser that cannot run Analytics.
      this.queued = undefined;
      Sentry.captureException(error);
    }
  }

  /** Sends a `page_view` at once, or queues it until the SDK is up. Dropped where there is no SDK. */
  private record(view: PageView): void {
    if (this.send) {
      this.send(view);
    } else {
      this.queued?.push(view);
    }
  }

  private pageView(): PageView {
    const path = routePattern(this.router.routerState.snapshot.root);
    return {
      page_path: path,
      page_location: window.location.origin + path,
      page_title: document.title,
    };
  }
}
