import { toSignal } from "@angular/core/rxjs-interop";
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from "@angular/core";
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from "@angular/router";
import { filter, map } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { ImageUploadService } from "../../core/upload/image-upload.service";
import { CONSOLE_LINKS, NAV_LINKS } from "../nav-config";
import { HlmIconButton } from "../../ui/icon-button/icon-button";
import { HlmSheet, HlmSheetBody, HlmSheetHeader } from "../../ui/sheet/sheet";
import { ToastService } from "../../ui/toast/toast.service";
import { AccountPanelComponent } from "../account-panel/account-panel.component";
import { AppNavIconTrayComponent } from "./app-nav-icon-tray.component";
import { AppNavModuleMenuComponent } from "./app-nav-module-menu.component";
import { TrackerPreloadService } from "./tracker-preload.service";
import { BrandLogoComponent } from "../brand-logo/brand-logo.component";
import { ConsoleMenuComponent } from "../console-menu/console-menu.component";
import { NavMenuState } from "./app-nav-menu-state";
import { OfflineStripComponent } from "../offline-strip/offline-strip.component";
import { GENERIC_TITLE, moduleLabelFor, routeSegmentOf } from "./app-nav.util";

/**
 * Full-width top bar for /spotting, /profile and /about — logo, cross-feature nav, theme toggle
 * and login/out. `/tracker` deliberately keeps its own compact floating pill instead of this
 * (it's a full-bleed map; a full-width bar would eat into the viewport for no benefit there).
 *
 * The bar itself spans the viewport (its host is full-bleed via a negative-margin breakout — see
 * host binding below) with an inner `max-w-5xl` row so its content still lines up with the page
 * body underneath. "Add a Spotting Entry" used to be projected in here via <ng-content>; it now
 * lives on the /spotting pages themselves (see ReportSheetService) since it isn't a nav action.
 *
 * Both link variants are always in the DOM and CSS picks one by the bar's own width: the host is a
 * named size container (`@container/nav`), and from `@5xl` (64rem) the full inline link row shows,
 * below it the single "current module ▾" trigger (`<app-nav-module-menu>`), with the long wordmark
 * from `@7xl` (80rem). So the server HTML carries every module link for crawlers and link previews,
 * the first paint is the final one (no collapsed-then-expanded flash on each module navigation,
 * where this bar is recreated), and nothing is measured with JavaScript. A size container applies
 * style and inline-size containment but not layout containment, so the `position: fixed` sheets
 * inside the bar still anchor to the viewport.
 *
 * shortcut: the breakpoints fit the common rows, so for the four seconds the avatar pill spells out
 * "Welcome back, NAME" a signed-in row can clip its last link (Profile just past 80rem, an admin's
 * Console up to about 88rem, for a short first name), where the old measurement folded the whole
 * row to the trigger; upgrade to a JS measurement only if that is ever reported.
 */
@Component({
  selector: "app-nav",
  imports: [
    RouterLink,
    RouterLinkActive,
    HlmIconButton,
    HlmSheet,
    HlmSheetHeader,
    HlmSheetBody,
    AccountPanelComponent,
    AppNavIconTrayComponent,
    AppNavModuleMenuComponent,
    BrandLogoComponent,
    ConsoleMenuComponent,
    OfflineStripComponent,
  ],
  // Full-bleed, but not via a percentage-math breakout trick (that was tried and genuinely
  // broke: every page renders this inside a `p-4 sm:p-6 ...` wrapper, and `left-1/2 -ml-[50vw]`
  // silently assumes the wrapper has *zero* padding — with real padding present, the two
  // percentages resolve against different effective boxes and stop canceling out, landing the
  // bar noticeably offset from the true viewport edge, which is exactly the "half the logo is
  // cut off, and the right side stops short with phantom padding" bug this replaces). The actual
  // fix is structural instead: every page places `<app-nav>` *before*, as a sibling of, that
  // padded/width-capped wrapper — see e.g. spotting-shell.page.ts — so this component is never
  // nested inside anything narrower than the real page in the first place, and `w-full` alone
  // is correct with no offset math at all. `sticky` (not `relative`) anchors it to the viewport
  // top once scrolled.
  //
  // z-[45], not the z-30 its own dropdown uses internally: `position: sticky` plus *any*
  // explicit z-index makes an element a stacking-context root, which means this bar's z-index is
  // what decides its (and everything inside it, e.g. that z-30 dropdown's) rank against *other*
  // page content's own stacking contexts — the dropdown's z-30 only ever settles ties *within*
  // this bar. Page content includes other z-20/z-40 sticky bars (e.g. line-overview's line-name
  // row, line-details' sticky header) that come later in the DOM, and same-z-index ties resolve
  // by DOM order — so without this bar outranking them outright, later-DOM same-or-higher-z
  // content would paint over this bar's dropdown regardless of the dropdown's own z-index.
  // z-[45] sits above every sticky-bar z-index used anywhere else in page content (the highest
  // today is z-40) while staying *below* the app's own overlay layer — sheet/dialog content and
  // the combobox popover are all z-50 — so this bar never paints over a sheet or dialog that's
  // open at the same time (sheets in this app render inline, not portaled, so this bar's
  // z-index has to actually lose that fight, not just avoid it by coincidence).
  host: {
    class:
      "@container/nav sticky top-0 z-[45] block w-full border-b bg-background transition-shadow",
    "[class.shadow-lg]": "_scrolled()",
  },
  template: `
    <div class="flex items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 lg:px-8">
      <div class="flex min-w-0 items-center gap-2 sm:gap-4">
        <!-- The wordmark is hidden below @7xl, and the logo is aria-hidden, so the link names itself. -->
        <a
          routerLink="/spotting"
          class="flex shrink-0 items-center gap-2"
          [attr.aria-label]="GENERIC_TITLE"
        >
          <svg app-brand-logo class="h-9 w-auto"></svg>
          <span class="hidden text-lg font-semibold whitespace-nowrap @7xl/nav:inline">{{
            GENERIC_TITLE
          }}</span>
        </a>

        <!-- @5xl/nav:overflow-x-clip (not overflow-hidden) deliberately, and only from @5xl up,
             where the inline link row is what's shown: below it this row holds just the collapsed
             trigger, and the dropdown panel it opens is deliberately *wider* than that
             (right-anchored, extending left from the trigger), so clipping there would chop off the
             left half of the panel. From @5xl up it only contains the link row's own overflow when
             the tray is wider than usual. "clip" over "hidden": "hidden" on one axis forces the
             other to a non-visible value too (the same axis-forcing quirk fixed elsewhere in this
             app) and would clip the Console dropdown vertically; "clip" clips only the axis it's
             given. -->
        <div
          class="text-muted-foreground relative flex min-w-0 flex-1 items-center gap-4 text-sm @5xl/nav:overflow-x-clip"
          (mouseenter)="menu.onModuleMenuEnter()"
          (mouseleave)="menu.onModuleMenuLeave()"
        >
          <div class="hidden min-w-0 items-center gap-4 @5xl/nav:flex">
            @for (link of navLinks; track link.path) {
              <a
                [routerLink]="link.path"
                routerLinkActive="text-foreground font-medium"
                [routerLinkActiveOptions]="{ exact: link.exact }"
                class="hover:text-foreground shrink-0 whitespace-nowrap"
                (pointerenter)="link.path === '/tracker' && trackerPreload.preload()"
                (focus)="link.path === '/tracker' && trackerPreload.preload()"
              >
                {{ link.label }}
              </a>
            }
            @if (auth.isLoggedIn()) {
              <a
                routerLink="/profile"
                routerLinkActive="text-foreground font-medium"
                class="hover:text-foreground shrink-0 whitespace-nowrap"
              >
                Profile
              </a>
            }
            @if (auth.isAdmin()) {
              <div app-console-menu showChevron [hoverCapable]="menu.hoverCapable()"></div>
            }
          </div>
          <app-nav-module-menu
            [open]="menu.moduleMenuOpen()"
            (openChange)="menu.moduleMenuOpen.set($event)"
            [hoverCapable]="menu.hoverCapable()"
            [links]="navLinks"
            [consoleLinks]="consoleLinks"
            [isLoggedIn]="auth.isLoggedIn()"
            [isAdmin]="auth.isAdmin()"
            [currentModuleLabel]="currentModuleLabel()"
            (triggerClick)="menu.onModuleMenuTriggerClick()"
            (preloadTracker)="trackerPreload.preload()"
          />
        </div>
      </div>
      <div
        app-nav-icon-tray
        class="flex shrink-0 items-center gap-2"
        (accountRequested)="accountPanelOpen.set(true)"
      ></div>
    </div>
    <app-offline-strip />

    <hlm-sheet [open]="accountPanelOpen()" (openChange)="accountPanelOpen.set($event)" side="right">
      <div hlmSheetHeader class="flex items-center justify-between gap-2">
        <h2 class="text-base font-semibold">Account</h2>
        <button
          hlmIconBtn
          class="-mr-1.5"
          aria-label="Close"
          title="Close"
          (click)="accountPanelOpen.set(false)"
        >
          <svg
            viewBox="0 0 24 24"
            class="size-4"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div hlmSheetBody>
        <app-account-panel (loggedOut)="accountPanelOpen.set(false)" />
      </div>
    </hlm-sheet>
  `,
})
export class AppNavComponent {
  protected readonly auth = inject(AuthService);
  protected readonly uploads = inject(ImageUploadService);
  private readonly toast = inject(ToastService);
  protected readonly GENERIC_TITLE = GENERIC_TITLE;
  protected readonly navLinks = NAV_LINKS;
  protected readonly consoleLinks = CONSOLE_LINKS;
  /** Fetches the tracker's chunks on intent (a pointer entering, which a finger landing does too,
   * or focus) over a Tracker link. */
  protected readonly trackerPreload = inject(TrackerPreloadService);

  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Open/close state for the collapsed module menu and the Console hover dropdown. */
  protected readonly menu = new NavMenuState();

  private readonly routeSegment = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => routeSegmentOf(this.router.url)),
    ),
    { initialValue: routeSegmentOf(this.router.url) },
  );
  /** The nav-link label for whichever module is currently active — what shows on the collapsed
   * trigger. */
  protected readonly currentModuleLabel = computed(() => moduleLabelFor(this.routeSegment()));

  protected readonly accountPanelOpen = signal(false);

  /** Anchored-shadow cue for the sticky nav — see the `[class.shadow-lg]` host binding. A small
   * threshold rather than exactly 0 avoids the shadow flickering on/off from sub-pixel scroll
   * jitter right at the very top. */
  protected readonly _scrolled = signal(false);

  constructor() {
    // Fires once, on the pending→0 edge, regardless of which page actually queued the
    // upload(s) — this is the one thing mounted everywhere an upload could plausibly still be
    // running, so it's the natural place to tell the user it's now safe to close the tab.
    let wasUploading = false;
    effect(() => {
      const pending = this.uploads.pendingCount();
      if (pending === 0 && wasUploading) {
        this.toast.success(
          "Uploads complete",
          "All your photos have been uploaded — you can close this tab now.",
        );
      }
      wasUploading = pending > 0;
    });

    afterNextRender(() => {
      this.menu.hoverCapable.set(window.matchMedia("(hover: hover) and (pointer: fine)").matches);

      const onScroll = () => this._scrolled.set(window.scrollY > 4);
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
      this.destroyRef.onDestroy(() => window.removeEventListener("scroll", onScroll));
    });
  }
}
