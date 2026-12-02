import { CdkTrapFocus } from "@angular/cdk/a11y";
import { DatePipe } from "@angular/common";
import {
  Component,
  DestroyRef,
  ErrorHandler,
  OnDestroy,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import { ToastService } from "../../../ui/toast/toast.service";
import { MediaNode } from "../data/gallery.queries";
import { imgurFit, imgurSrcset } from "../data/imgur.util";
import { mediaLabel } from "../data/media-label.util";

/** A swipe has to travel at least this far sideways, and further sideways than up or down: a tap,
 * or a vertical scroll that wobbles, must not flip the photo. */
const SWIPE_MIN_PX = 50;
/** `visualViewport.scale` is 1 at rest and above it once the visitor has pinch-zoomed the page. The
 * margin keeps a rounding error from reading as a zoom, which would switch swiping off for good. */
const ZOOMED_SCALE = 1.01;
/** What the browser is told about the photo's slot, to pick `l` or `h` from the srcset: the width
 * of the stage, which is the page less the Details column (`w-72`) from `lg` up, and less the
 * stage's own padding (`p-3`) either way. The slot is smaller when the photo is height-bound, and
 * the pick is then a size too big at worst. */
const IMAGE_SIZES = "(min-width: 1024px) calc(100vw - 19.5rem), calc(100vw - 1.5rem)";
const NOT_FOUND = "/image-not-found.png";

/**
 * Full-screen photo viewer opened from the justified grid — the old app just opened the raw
 * image URL in a new tab; this instead shows the real image alongside whatever metadata the
 * backend actually has for it (uploader, upload date), matching the read-only "Details" panel
 * pattern already familiar from ng-zorro's own image preview, without pulling in a whole image
 * library for what's otherwise a plain overlay.
 *
 * It is a modal dialog (`role="dialog"`, `aria-modal`). `cdkTrapFocus` with auto-capture moves
 * focus to the first tabbable element (the Close button) when it opens, keeps Tab inside it, and
 * hands focus back to whatever had it before (the thumbnail that opened it) when it is destroyed.
 *
 * The host owns the list: it passes the photos either side of `media` as `prev` / `next` (null at
 * either end, or when it has no list, as the incident card does) and moves on when `navigate`
 * emits one of them. ArrowLeft / ArrowRight, a touch swipe and the two buttons all end there. The
 * buttons stay in the DOM, `aria-disabled`, at either end: a disabled button that has focus
 * drops it, and that would let focus out of the trap. A swipe stands aside while the page is
 * pinch-zoomed: spotters zoom in to read a vehicle number, and then a sideways drag has to pan the
 * photo. A `sharePath` adds a Share button.
 *
 * The photo is the `h` (1024 px) Imgur size, not the 0.3 to 1 MB original, with `l` (640 px) on
 * a screen too small to need more, and an Open original link for anyone who wants every pixel. The
 * `width` and `height` attributes reserve the photo's box before it arrives, and the `m`
 * thumbnail (cached already when the grid took `m`, a small request when it took `l`) fills that
 * box meanwhile, as a background that the photo then paints over: scaled up to the box it is a soft
 * preview (no blur filter). From `lg` up `lg:w-auto` takes back the width the attribute gives, so
 * the box is the photo's own shape, as before the attributes (their aspect ratio still reserves
 * it: measured in Chromium, the same box before and after the photo arrives); below `lg` the
 * attribute's width stays, because the Details column sits under the photo there and moves with
 * its height.
 */
@Component({
  selector: "app-media-viewer",
  imports: [CdkTrapFocus, DatePipe],
  host: {
    class: "fixed inset-0 z-50 flex flex-col bg-black/90",
    role: "dialog",
    "aria-modal": "true",
    "aria-label": "Photo viewer",
    "(click)": "close.emit()",
    "(document:keydown.escape)": "onEscape()",
    // Angular matches these only without a modifier, so Alt+Left (browser Back) is left alone.
    "(document:keydown.arrowleft)": "step(prev())",
    "(document:keydown.arrowright)": "step(next())",
  },
  template: `
    <div cdkTrapFocus [cdkTrapFocusAutoCapture]="true" class="flex min-h-0 flex-1 flex-col">
      <div class="flex items-center justify-end gap-1 p-3">
        @if (sharePath()) {
          <!-- stopPropagation: the host closes the viewer on any click that reaches it. -->
          <button
            type="button"
            class="text-white/80 hover:text-white inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-white/50"
            data-testid="media-viewer-share"
            (click)="$event.stopPropagation(); share()"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-4"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
            </svg>
            Share
          </button>
        }
        <!-- cdkFocusInitial: focus lands here on open, ahead of Share, which comes first in the DOM. -->
        <button
          type="button"
          cdkFocusInitial
          class="text-white/80 hover:text-white inline-flex size-9 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/50"
          aria-label="Close"
          (click)="$event.stopPropagation(); close.emit()"
        >
          <svg
            viewBox="0 0 24 24"
            class="size-5"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path stroke-linecap="round" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div
        class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden"
        (click)="$event.stopPropagation()"
      >
        <!-- touch-pan-y: the browser keeps vertical scrolling and pinch zoom and leaves sideways
             drags to the swipe handlers (it would otherwise cancel the pointer mid-swipe). Zoomed
             in, a sideways drag must pan the photo, so touch-pan-x is added and swipes stop. -->
        <div
          class="relative flex flex-1 touch-pan-y touch-pinch-zoom items-center justify-center p-3 lg:min-h-0"
          [class.touch-pan-x]="zoomed()"
          data-testid="media-viewer-stage"
          (pointerdown)="onPointerDown($event)"
          (pointerup)="onPointerUp($event)"
          (pointercancel)="onPointerCancel()"
        >
          <!-- A one-photo loop, keyed by the photo: a step makes a new <img>. A reused one keeps
               painting the old photo, in the new photo's box, until the new file is decoded, and
               the placeholder behind it never shows.
               fetchpriority: this is what the visitor came for, and the LCP element of a shared link. -->
          @for (shown of [media()]; track shown.id) {
            <img
              [src]="image().src"
              [attr.srcset]="image().srcset"
              [attr.sizes]="image().srcset ? imageSizes : null"
              [attr.width]="image().width"
              [attr.height]="image().height"
              fetchpriority="high"
              [alt]="label()"
              [style.background-image]="image().placeholder"
              class="max-h-[70vh] max-w-full rounded-lg bg-contain bg-center bg-no-repeat object-contain lg:max-h-full lg:w-auto"
              (error)="onImageError($event)"
            />
          }
          @if (prev() || next()) {
            <button
              type="button"
              class="absolute top-1/2 left-3 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white outline-none hover:bg-black/70 focus-visible:ring-2 focus-visible:ring-white/50 aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-black/50"
              aria-label="Previous photo"
              data-testid="media-viewer-prev"
              [attr.aria-disabled]="!prev()"
              (click)="step(prev())"
            >
              <svg
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              class="absolute top-1/2 right-3 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white outline-none hover:bg-black/70 focus-visible:ring-2 focus-visible:ring-white/50 aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-black/50"
              aria-label="Next photo"
              data-testid="media-viewer-next"
              [attr.aria-disabled]="!next()"
              (click)="step(next())"
            >
              <svg
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          }
        </div>

        <div
          class="flex w-full flex-col gap-4 p-4 text-white lg:w-72 lg:shrink-0 lg:overflow-y-auto"
        >
          <h3 class="text-xs font-semibold tracking-wide text-white/50 uppercase">Details</h3>
          @if (media().uploader?.nickname) {
            <div>
              <p class="text-xs text-white/50">Uploaded by</p>
              <p class="text-sm">{{ media().uploader?.nickname }}</p>
            </div>
          }
          <div>
            <p class="text-xs text-white/50">Uploaded on</p>
            <p class="text-sm">{{ media().createdDate | date: "mediumDate" }}</p>
          </div>
          @if (media().file; as file) {
            <a
              [href]="file.url"
              target="_blank"
              rel="noopener"
              class="w-fit rounded text-sm underline underline-offset-4 outline-none hover:text-white/80 focus-visible:ring-2 focus-visible:ring-white/50"
              data-testid="media-viewer-original"
              >Open original<span class="sr-only"> (opens in a new tab)</span></a
            >
          }
        </div>
      </div>
    </div>
  `,
})
export class MediaViewerComponent implements OnDestroy {
  readonly media = input.required<MediaNode>();
  /** The photos either side of `media` in the host's list; null at an end, or with no list. */
  readonly prev = input<MediaNode | null>(null);
  readonly next = input<MediaNode | null>(null);
  /** The router path of this photo's own page (`/gallery/:mediaId`). Set, it adds a Share button.
   * A path, not a URL: the server renders the button too, and only the browser knows the origin. */
  readonly sharePath = input<string | null>(null);
  readonly close = output<void>();
  /** The photo the visitor asked for: always the current `prev` or `next`. */
  readonly navigate = output<MediaNode>();

  private readonly isBrowser = injectIsBrowser();
  private readonly toast = inject(ToastService);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly label = computed(() => mediaLabel(this.media()));
  protected readonly imageSizes = IMAGE_SIZES;
  /** What the photo is shown from: `h` by default, `l` through the srcset where that is enough. A
   * URL that is not Imgur's, or a photo smaller than a size, stays the file itself. */
  protected readonly image = computed(() => {
    const { file, width, height } = this.media();
    if (!file) {
      return { src: NOT_FOUND, srcset: null, width: null, height: null, placeholder: null };
    }
    const srcset = imgurSrcset(file.url, width, height, ["l", "h"]);
    const sized = width > 0 && height > 0;
    return {
      src: imgurFit(file.url, width, height, "h"),
      srcset,
      width: sized ? width : null,
      height: sized ? height : null,
      placeholder: srcset ? `url("${imgurFit(file.url, width, height, "m")}")` : null,
    };
  });
  /** The page is pinch-zoomed. Browser only: nothing zooms on the server. */
  protected readonly zoomed = signal(false);
  private swipeStart: { x: number; y: number } | null = null;

  constructor() {
    if (this.isBrowser) {
      document.body.style.overflow = "hidden";
      this.followPinchZoom();
    }
  }

  /** `visualViewport` fires `resize` when the visitor pinch-zooms, and the page has no other
   * event for it. The page may already be zoomed when the viewer opens. */
  private followPinchZoom(): void {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const sync = () => this.zoomed.set(viewport.scale > ZOOMED_SCALE);
    sync();
    viewport.addEventListener("resize", sync);
    this.destroyRef.onDestroy(() => viewport.removeEventListener("resize", sync));
  }

  protected onEscape(): void {
    this.close.emit();
  }

  /** A sized copy that will not load falls back to the file itself, and that to the placeholder.
   * The srcset goes first: it outranks `src`, so a new `src` would be ignored while it is there.
   * A placeholder that will not load either ends it: there is nothing left to try, and going back
   * to the file would start the chain again for good. */
  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img.getAttribute("src") === NOT_FOUND) {
      return;
    }
    const original = this.media().file?.url;
    img.removeAttribute("srcset");
    img.src = original && img.getAttribute("src") !== original ? original : NOT_FOUND;
  }

  /** Does nothing at an end of the list, where there is no photo to go to. */
  protected step(target: MediaNode | null): void {
    if (target) {
      this.navigate.emit(target);
    }
  }

  // Touch and pen only: a mouse has the buttons and the arrow keys, and a mouse drag would fight
  // text selection and the browser's own image drag. Only a lone primary pointer can swipe, so a
  // second finger (a pinch) calls it off, and so does a zoomed page, where the drag pans.
  protected onPointerDown(event: PointerEvent): void {
    this.swipeStart =
      event.isPrimary && event.pointerType !== "mouse" && !this.zoomed()
        ? { x: event.clientX, y: event.clientY }
        : null;
  }

  protected onPointerUp(event: PointerEvent): void {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start || !event.isPrimary) {
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) {
      // Dragging left pulls the next photo in from the right.
      this.step(dx < 0 ? this.next() : this.prev());
    }
  }

  protected onPointerCancel(): void {
    this.swipeStart = null;
  }

  /** The system share sheet on a phone or tablet whose browser has one, else the link goes to the
   * clipboard. Desktop Chrome, Edge and Safari have a share dialog too, but it is a clunky way to
   * pass a link on there. Runs from a click, so `navigator.share` is called inside the user gesture
   * it requires. */
  protected async share(): Promise<void> {
    const path = this.sharePath();
    if (!this.isBrowser || !path) {
      return;
    }
    const url = `${window.location.origin}${path}`;
    if (this.isTouchDevice() && typeof navigator.share === "function") {
      try {
        await navigator.share({ url, title: this.label() });
        return;
      } catch (error) {
        // Closing the share sheet rejects with AbortError: the visitor changed their mind.
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        // Anything else (blocked, refused data) is a real failure: report it, and still hand the
        // visitor the link by copying it.
        this.errorHandler.handleError(error);
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.toast.success("Link copied", "The link to this photo is on your clipboard.");
    } catch {
      // No clipboard (an insecure page) or permission refused: tell the visitor, the link is not on it.
      this.toast.error("Couldn't copy link");
    }
  }

  /** A coarse primary pointer is a finger: a phone or tablet. A browser with no `matchMedia`
   * counts as a desktop, and so does a touch laptop, whose primary pointer is its trackpad. */
  private isTouchDevice(): boolean {
    return (
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
    );
  }

  ngOnDestroy(): void {
    if (this.isBrowser) {
      document.body.style.overflow = "";
    }
  }
}
