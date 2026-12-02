import {
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { injectIsBrowser } from "../../core/composables/is-browser";
import { AD_DISCLOSURE, ADS_CONFIG } from "../../core/ads/ads.config";
import { InfoPopover } from "../info-popover/info-popover";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/**
 * Fill lifecycle of an AdSense unit, derived from the `data-ad-status` attribute that the
 * AdSense library writes onto the mounted `<ins>` element (`"filled"` / `"unfilled"`).
 */
export type AdFillState = "pending" | "filled" | "unfilled";

/**
 * True when the given query string (e.g. `window.location.search`) opts into the ad-preview
 * placeholder. Exported as a pure predicate so it is unit-testable without a component harness.
 */
export function isAdPreviewEnabled(search: string): boolean {
  return new URLSearchParams(search).has("adpreview");
}

/**
 * Maps a raw `data-ad-status` attribute value to the fill lifecycle. Exported as a pure helper
 * so it is unit-testable without a component harness. Only the exact `"filled"` / `"unfilled"`
 * values map to their states; anything else (including null/undefined) maps to `"pending"`.
 */
export function mapAdStatus(status: string | null | undefined): AdFillState {
  if (status === "filled") {
    return "filled";
  }
  if (status === "unfilled") {
    return "unfilled";
  }
  return "pending";
}

/**
 * A single manually-placed AdSense unit.
 *
 * ## Config contract
 * The publisher client (`data-ad-client`) and every logical slot → unit-id mapping live in
 * `core/ads/ads.config.ts` (`ADS_CONFIG`). Call sites either pass a resolved id via `slotId`, or
 * use `resolveAdSlot()` against a typed `AdSlotKey`. All slots currently reuse the one unit
 * `"3724291191"` ("mlptf"); adding a distinct unit is a one-line config change, not a component
 * change.
 *
 * ## Render rules
 * - Server-side: a configured slot renders its wrapper, the fixed-height invisible block, so the
 *   space is reserved in the SSR HTML and nothing below it moves when the unit mounts. Everything
 *   inside the wrapper waits for `render`, which only `afterNextRender` in the browser flips, so
 *   the SSR HTML holds no ad markup and both sides hydrate the same empty block.
 * - Unconfigured: when `slotId` is absent and placeholder mode is off, nothing is rendered — not
 *   even an empty box — so an unconfigured slot never reserves layout or emits ad markup.
 *
 * ## Placeholder modes (QA)
 * 1. `placeholder` input — force the dashed preview box from a template.
 * 2. `?adpreview=1` query param — read once at init (browser-guarded `location.search` check) for
 *    ad-hoc QA without a code change. It applies after the first render, so the hydrated DOM
 *    matches the server's (which cannot see it). Either mode shows the slot id in a dashed box instead of
 *    the real `<ins>`, so placements can be verified in dev (where `ADS_CONFIG.enabled` is false).
 *
 * ## Ad push
 * The `adsbygoogle` loader script is already in `index.html` (do NOT re-add it). The push
 * `(window.adsbygoogle = window.adsbygoogle || []).push({})` is queued only when the browser
 * platform is active, a real (non-placeholder) slot id is set, and the element first scrolls into
 * view (a one-shot `IntersectionObserver`), so no fill is requested for off-screen units.
 *
 * ## Fill lifecycle (visibility)
 * The wrapper reserves EXACTLY `minHeightPx` — a fixed height with `overflow-hidden`, so a taller
 * creative can never grow or spill out of the reserved block, while shorter creatives sit
 * centered in it. Visibility follows the three-state lifecycle derived from the `data-ad-status`
 * attribute AdSense sets on the `<ins>` (see `mapAdStatus()`):
 * - `"pending"` (no status yet): the block still reserves its exact space (CLS protection) but is
 *   fully invisible — no border, background, or label. QA placeholder mode is exempt: with no real
 *   `<ins>` there is never a status, so the dashed box always shows.
 * - `"filled"`: the optional label caption and the bordered/background chrome are revealed around
 *   the creative.
 * - `"unfilled"`: the whole unit collapses (`display:none`) only when it is below the viewport at
 *   that moment. On screen or above it, collapsing would shift what the reader is looking at, so
 *   the block keeps its space and stays invisible.
 * A browser-only `MutationObserver` on the host element (`attributeFilter: ["data-ad-status"]`,
 * created in `afterNextRender` alongside the IntersectionObserver) mirrors every status change
 * into the `fillState` signal; BOTH observers are disconnected in `ngOnDestroy`. The server
 * renders only the empty pending block — the fill-state logic only affects the client.
 *
 * ## Caps
 * Per the plan, no more than **2 ad units per page** — enforce that at the page level; this
 * component renders exactly one unit per instance.
 *
 * ## Disclosure tooltip
 * The `label` caption ("Advertisement") is the trigger of a shared `app-info-popover` carrying
 * `AD_DISCLOSURE` (`core/ads/ads.config.ts`) — the one place the "why we run ads" wording lives.
 * The shared popover already owns the interaction: hover/focus on `(hover: hover) and (pointer:
 * fine)` devices, tap toggle on touch, Escape and outside-click close. `align="center"` matters
 * here rather than being cosmetic: the panel lives inside this unit's `overflow-hidden` block, so
 * the edge-anchored defaults would clip it on narrow placements, while centered it stays inside
 * every configured unit.
 *
 * The trigger is shrink-wrapped (`self-center`, not a stretched flex child): the popover tracks
 * hover on its own host, so a full-width host would make the whole caption ROW a hotspot and pop
 * the panel open from anywhere above the creative. It now covers only the caption pill — the text
 * plus its trailing "i" glyph (`iconPosition="end"`), padded by `captionTriggerClasses` — while
 * staying row-centered, so the centered panel sits where it did before.
 */
@Component({
  selector: "app-ad-slot",
  host: { class: "block" },
  imports: [InfoPopover],
  template: `
    @if (isPlaceholder() || slotId()) {
      <div
        class="flex flex-col justify-center gap-1 overflow-hidden rounded-lg p-3"
        [class]="chromeClasses()"
        [style.height.px]="minHeightPx()"
        [class.invisible]="fillState() !== 'filled' && !isPlaceholder()"
        [class.hidden]="collapsed()"
      >
        @if (render()) {
          @if (label() && (isPlaceholder() || fillState() === "filled")) {
            <app-info-popover
              class="self-center"
              [label]="disclosure.label"
              [content]="disclosure.body"
              align="center"
              iconPosition="end"
              [triggerClasses]="captionTriggerClasses"
              [showMethodologyLink]="false"
              testId="ad-disclosure-popover"
            >
              <span class="text-muted-foreground text-[10px] tracking-wider uppercase">
                {{ label() }}
              </span>
            </app-info-popover>
          }
          @if (isPlaceholder()) {
            <div
              class="border-border text-muted-foreground flex flex-1 items-center justify-center rounded-md border-2 border-dashed p-4 text-center text-xs"
            >
              {{ placeholderText() }}
            </div>
          } @else {
            <ins
              class="adsbygoogle"
              [attr.data-ad-client]="adClient"
              [attr.data-ad-slot]="slotId()"
              [attr.data-ad-format]="format()"
              data-full-width-responsive="true"
              style="display: block"
            ></ins>
          }
        }
      </div>
    }
  `,
})
export class AdSlotComponent implements OnDestroy {
  /** The AdSense unit id for this placement. `undefined` (unset) → nothing renders. */
  readonly slotId = input<string | undefined>();
  /** The `data-ad-format` value handed to AdSense. Defaults to the responsive `"auto"`. */
  readonly format = input<string>("auto");
  /**
   * Fixed reserved height (px) of the unit's block — laid out before the ad fills (CLS guard)
   * and never grown beyond: `overflow-hidden` clips any taller creative.
   */
  readonly minHeightPx = input.required<number>();
  /** Optional disclosure caption rendered above the unit (typically `"Advertisement"`). */
  readonly label = input<string | undefined>();
  /** Force the dashed QA preview box regardless of config. */
  readonly placeholder = input<boolean>(false);

  private readonly isBrowser = injectIsBrowser();
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private observer: IntersectionObserver | undefined;
  private fillObserver: MutationObserver | undefined;

  private readonly adPreviewParam = this.isBrowser && isAdPreviewEnabled(window.location.search);

  protected readonly adClient = ADS_CONFIG.client;
  /** The single "why we run ads" explanation, shown by the disclosure popover on the caption. */
  protected readonly disclosure = AD_DISCLOSURE;
  protected readonly render = signal(false);
  protected readonly fillState = signal<AdFillState>("pending");
  /** Set once AdSense reports the unit unfilled while it was below the viewport. */
  protected readonly collapsed = signal(false);
  // `?adpreview` counts only after the first render, so hydration sees what the server rendered.
  protected readonly isPlaceholder = computed(
    () => this.placeholder() || (this.render() && this.adPreviewParam),
  );
  protected readonly placeholderText = computed(() => this.slotId() ?? "unconfigured");
  /** Border/background chrome only for the QA placeholder or once a creative has filled. */
  protected readonly chromeClasses = computed(() =>
    this.isPlaceholder() || this.fillState() === "filled"
      ? "border-border/60 bg-background border"
      : "",
  );
  /**
   * Padding (and a matching tint on hover) that turns the bare micro-caption into a pill with a
   * comfortable hover target — merged onto the popover's trigger button, so the padding belongs to
   * the thing the pointer can actually hit.
   */
  protected readonly captionTriggerClasses = "px-2 py-0.5 transition-colors hover:bg-muted/60";

  constructor() {
    afterNextRender(() => {
      if (!this.isBrowser) {
        return;
      }
      this.render.set(true);
      if (this.isPlaceholder() || !this.slotId()) {
        return;
      }
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              this.pushAd();
              this.observer?.disconnect();
              this.observer = undefined;
              break;
            }
          }
        },
        { threshold: 0 },
      );
      this.observer.observe(this.elementRef.nativeElement);
      this.observeFillStatus();
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.fillObserver?.disconnect();
  }

  /**
   * Mirrors AdSense's `data-ad-status` writes on the `<ins>` into `fillState`. Browser-only
   * (called from `afterNextRender`); disconnected in `ngOnDestroy`. Defensive: a mutation
   * without a readable attribute never throws and leaves the state untouched.
   */
  private observeFillStatus(): void {
    this.fillObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const mutated = mutation.target instanceof Element ? mutation.target : null;
        const status =
          mutated?.getAttribute("data-ad-status") ??
          this.elementRef.nativeElement
            .querySelector("ins[data-ad-status]")
            ?.getAttribute("data-ad-status");
        if (status !== null && status !== undefined) {
          this.applyStatus(mapAdStatus(status));
        }
      }
    });
    this.fillObserver.observe(this.elementRef.nativeElement, {
      attributes: true,
      attributeFilter: ["data-ad-status"],
      subtree: true,
    });
  }

  private applyStatus(state: AdFillState): void {
    this.fillState.set(state);
    const top = this.elementRef.nativeElement.getBoundingClientRect().top;
    if (state === "unfilled" && top >= window.innerHeight) {
      this.collapsed.set(true);
    } else if (state === "filled") {
      // A creative must never sit inside a collapsed block.
      this.collapsed.set(false);
    }
  }

  private pushAd(): void {
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  }
}
