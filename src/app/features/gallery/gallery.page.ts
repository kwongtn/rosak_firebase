import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ErrorHandler,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from "@angular/core";
import { Meta, Title } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { injectIsBrowser } from "../../core/composables/is-browser";
import {
  GraphQLClient,
  GraphQLRequestError,
  graphqlResource,
} from "../../core/graphql/graphql-client";
import { resolveAdSlot } from "../../core/ads/ads.config";
import { ToastService } from "../../ui/toast/toast.service";
import { HlmButton } from "../../ui/button/button";
import { HlmSkeleton } from "../../ui/skeleton/skeleton";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import {
  MEDIA_BY_ID_QUERY,
  MEDIA_YEAR_COUNTS_QUERY,
  MEDIAS_QUERY,
  MediaByIdQueryData,
  MediaByIdQueryVars,
  MediaNode,
  MediaYearCountsQueryData,
  MediasFeedQueryData,
  MediasFeedQueryVars,
} from "./data/gallery.queries";
import { getImgurThumbnail } from "./data/imgur.util";
import { mediaLabel } from "./data/media-label.util";
import { GalleryYearSliderComponent } from "./year-slider/gallery-year-slider.component";
import {
  JustifiedGridComponent,
  TARGET_ROW_HEIGHT,
} from "./justified-grid/justified-grid.component";
import { MediaViewerComponent } from "./media-viewer/media-viewer.component";

const PAGE_SIZE = 24;
/** The first photos are the page's LCP candidates, so they load eagerly (the very first at high
 * priority); everything after them stays lazy. */
const EAGER_IMAGE_COUNT = 4;
/** Relative widths for the initial-load skeleton, echoing the justified grid's own mix of
 * landscape/portrait/wide tiles (each row's numbers are flex-grow weights, not real aspect
 * ratios) so the loading state previews the real layout's character instead of a uniform grid —
 * and so there's no jarring reflow-of-shape once actual photos replace it. Fixed, not random:
 * this can render on the server, where a per-load-random pattern would mismatch on hydration. */
const SKELETON_ROWS: number[][] = [
  [1.6, 1, 2.2, 1.3],
  [1, 1.8, 1, 1.5, 1.1],
  [2, 1.2, 1.6, 1],
];

/** What /gallery carries when no photo is open: the route's title (app.routes.ts) and the
 * site-wide share image from src/index.html, which an open photo overrides. */
const DEFAULT_TITLE = "MLPTF | Gallery";
const DEFAULT_SHARE_IMAGE = "https://community.mlptf.org.my/share-card.png";
const DEFAULT_IMAGE_ALT =
  "MLPTF: community-run Malaysian public transport spotting, tracking and incident log.";

interface YearGroup {
  year: number;
  items: MediaNode[];
}

/**
 * /gallery — community-submitted spotting photos. Ported from gallery.component.ts, but fixing
 * the one thing every prior doc pass and this rewrite plan flagged as the real problem: the old
 * page fetched every image that has ever existed in one request (`mediasGroupByPeriod` has no
 * pagination argument at all — see archive/frontend-map/gallery.md). This uses the `medias` Relay
 * connection instead, which is genuinely paginated, loading a reasonable first page and more
 * only on request.
 */
@Component({
  selector: "app-gallery",
  imports: [
    HlmButton,
    HlmSkeleton,
    AdSlotComponent,
    AppNavComponent,
    AppFooterComponent,
    GalleryYearSliderComponent,
    JustifiedGridComponent,
    MediaViewerComponent,
  ],
  templateUrl: "./gallery.page.html",
})
export class GalleryPage {
  /** Absent on the bare `/gallery` route (see app.routes.ts) — that's the closed state. */
  readonly mediaIdParam = input<string | undefined>(undefined, { alias: "mediaId" });

  private readonly isBrowser = injectIsBrowser();
  private readonly graphql = inject(GraphQLClient);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);

  protected readonly skeletonRows = SKELETON_ROWS;
  protected readonly skeletonRowHeight = TARGET_ROW_HEIGHT;
  protected readonly eagerImageCount = EAGER_IMAGE_COUNT;
  protected readonly selectedMedia = signal<MediaNode | null>(null);
  /** True from a shared link's first render until its photo is closed. The link lands on one photo
   * over a grid nobody has looked at, so that grid stays at the thumbnail size and lazy: its 24 tiles
   * would otherwise take the sharper `l` (about 1.6 MB on a 2x or 3x screen) next to the photo's
   * 0.2 MB. A photo opened from the grid, or later by Back or Forward, never sets it: those tiles are
   * on screen already, and taking their sizes away would only fetch them again. */
  protected readonly sharedLanding = signal(false);
  private landed = false;

  protected readonly footerEndSlotId = resolveAdSlot("footerEnd");
  protected readonly footerEndRightSlotId = resolveAdSlot("footerEndRight");
  /** Renders once, between the first and second year sections (see the @if ($index === 0)
   * block in the template) — below lg only, where it pairs with footerEnd for the page's
   * 2-unit density cap; on lg+ the sidebar unit replaces it (see gallerySidebarSlotId). */
  protected readonly galleryBetweenYearsSlotId = resolveAdSlot("galleryBetweenYears");
  /** Desktop-only (lg+) unit under the year slider in the right aside — mutually exclusive
   * with galleryBetweenYears by breakpoint so every page state shows exactly 2 units
   * (this + footerEnd). See the template comments for the full cap rule. */
  protected readonly gallerySidebarSlotId = resolveAdSlot("gallerySidebar");

  protected readonly edges = signal<MediasFeedQueryData["medias"]["edges"]>([]);
  protected readonly hasMore = signal(true);
  protected readonly isLoading = signal(false);
  protected readonly isJumping = signal(false);
  protected readonly jumpTargetYear = signal<number | null>(null);

  /** Browser-only: SSR holds the response until an httpResource settles, and these counts feed
   * nothing but the year slider — the server HTML must not wait on an aggregate for it. The
   * slider fills in once the browser's own request lands (it reserves its space meanwhile). */
  private readonly yearCountsResource = graphqlResource<MediaYearCountsQueryData>(() =>
    this.isBrowser ? { query: MEDIA_YEAR_COUNTS_QUERY } : undefined,
  );
  protected readonly yearCounts = computed(() =>
    [...(this.yearCountsResource.data()?.mediasGroupByPeriod ?? [])].sort(
      (a, b) => b.year - a.year,
    ),
  );

  protected readonly yearGroups = computed<YearGroup[]>(() => {
    const groups: YearGroup[] = [];
    for (const edge of this.edges()) {
      // createdDate is YYYY-MM-DD; the labels format it in local time, so don't Date-parse (UTC).
      const year = Number(edge.node.createdDate.slice(0, 4));
      const last = groups.at(-1);
      if (last?.year === year) {
        last.items.push(edge.node);
      } else {
        groups.push({ year, items: [edge.node] });
      }
    }
    return groups;
  });

  private readonly _loadedYears = computed(() => new Set(this.yearGroups().map((g) => g.year)));

  /** Where the open photo sits in the loaded feed; -1 when it is not there, as with a shared link
   * to a photo the feed has not reached yet (then it has no neighbours to offer). */
  private readonly _openIndex = computed(() => {
    const id = this.selectedMedia()?.id;
    return id ? this.edges().findIndex((e) => e.node.id === id) : -1;
  });
  /** The loaded photo before (-1) or after (1) the open one: null at an end of what is loaded, and
   * for an open photo the feed has not reached. `edges` holds each photo once (see `loadMore`). */
  private neighbourOf(offset: -1 | 1): MediaNode | null {
    const index = this._openIndex();
    return index < 0 ? null : (this.edges()[index + offset]?.node ?? null);
  }
  protected readonly prevMedia = computed(() => this.neighbourOf(-1));
  protected readonly nextMedia = computed(() => this.neighbourOf(1));
  /** A boolean, not the neighbour: the effect that fetches the next page reads this, and must not
   * run again for a page that failed or came back empty (see the constructor). */
  private readonly _atFeedEnd = computed(() => this._openIndex() >= 0 && !this.nextMedia());
  /** The open photo's own route, built by the router so it is the very path the address bar shows.
   * Identical on the server and in the browser, so the viewer's Share button hydrates. */
  protected readonly sharePath = computed(() => {
    const id = this.selectedMedia()?.id;
    return id ? this.router.serializeUrl(this.router.createUrlTree(["/gallery", id])) : null;
  });

  constructor() {
    this.loadMore();
    // Keeps the open photo in sync with the URL both ways: a direct/shared link to
    // /gallery/:mediaId fetches that one photo and opens it, and Back/Forward closes or reopens
    // it to match. Opening/closing via the UI itself (onOpenMedia/onCloseMedia) sets
    // `selectedMedia` directly for instant feedback and navigates separately — by the time that
    // navigation lands here, `openMediaById`'s own already-open check makes this a no-op.
    effect(() => {
      const id = this.mediaIdParam();
      untracked(() => {
        // The first route the page sees decides it (see `sharedLanding`); closing ends it for good.
        if (!this.landed) {
          this.landed = true;
          this.sharedLanding.set(!!id);
        }
        if (id) {
          this.openMediaById(id);
        } else {
          this.selectedMedia.set(null);
          this.sharedLanding.set(false);
        }
      });
    });
    // Stepping onto the last photo loaded fetches the next page, so the viewer's Next arrow does not
    // hit a wall while the feed has more. It reads `_atFeedEnd`, a boolean: a page that fails or
    // comes back empty leaves it as it was, so this does not run again and retry in a loop. The
    // next photo the visitor opens tries once more. Browser only: nobody swipes on the server.
    effect(() => {
      if (this.isBrowser && this._atFeedEnd() && this.hasMore()) {
        untracked(() => this.loadMore());
      }
    });
    // Share metadata for the open photo, so the server HTML of a shared link previews as that
    // photo. The cleanup puts the defaults back when the photo changes, the viewer closes or the
    // page is left. `mediaIdParam` is read only to re-run this once the router has landed the
    // navigation: it resets the title to the route's on every NavigationEnd, which can come after
    // the viewer opened from a click.
    effect((onCleanup) => {
      const media = this.selectedMedia();
      this.mediaIdParam();
      if (!media) {
        return;
      }
      this.setPhotoMeta(media);
      onCleanup(() => this.restoreDefaultMeta());
    });
  }

  private setPhotoMeta(media: MediaNode): void {
    const label = mediaLabel(media);
    const title = `MLPTF | ${label}`;
    this.title.setTitle(title);
    this.meta.updateTag({ property: "og:title", content: title });
    this.meta.updateTag({
      property: "og:description",
      content: `${label}. A community spotting photo on the MLPTF gallery.`,
    });
    // A photo without a file keeps the site-wide share image.
    if (media.file) {
      this.meta.updateTag({
        property: "og:image",
        content: getImgurThumbnail(media.file.url, "h"),
      });
      this.meta.updateTag({ property: "og:image:alt", content: label });
    }
  }

  /** index.html carries og:image and og:image:alt but no og:title or og:description, so closing
   * puts the first two back and removes the last two. */
  private restoreDefaultMeta(): void {
    this.title.setTitle(DEFAULT_TITLE);
    this.meta.updateTag({ property: "og:image", content: DEFAULT_SHARE_IMAGE });
    this.meta.removeTag('property="og:title"');
    this.meta.removeTag('property="og:description"');
    this.meta.updateTag({ property: "og:image:alt", content: DEFAULT_IMAGE_ALT });
  }

  protected onOpenMedia(media: MediaNode): void {
    this.selectedMedia.set(media);
    this.router.navigate(["/gallery", media.id]);
  }

  /** Prev/next from the viewer. `replaceUrl`: stepping through photos must not stack history
   * entries, or Back would walk them one by one instead of returning to the grid. The share
   * metadata effect needs nothing here: it follows `selectedMedia`, exactly as on open. */
  protected onStepMedia(media: MediaNode): void {
    this.selectedMedia.set(media);
    this.router.navigate(["/gallery", media.id], { replaceUrl: true });
  }

  protected onCloseMedia(): void {
    this.selectedMedia.set(null);
    this.router.navigate(["/gallery"]);
  }

  private inFlightLoad: Promise<boolean> | undefined;
  /** The cursor of the last row the backend sent. Kept apart from `edges`, which leaves repeats
   * out: the next page starts after the rows seen, not after the last row kept. */
  private endCursor: string | null = null;
  /** The year the next page comes from. `null` is the whole feed, newest first, which is how the
   * page opens. A year is that one year of it (`filters: { createdYear }`): a year jump starts
   * there, and the pages after it stay in the year until it runs out and then go on to the next
   * older one. `endCursor` belongs to this feed and means nothing to another. */
  private feedYear: number | null = null;

  /** The next page of the feed, appended. Returns whether the load actually succeeded. Concurrent
   * calls share the same in-flight request rather than one bailing out with `false`, which would
   * read as a real failure: the constructor's own initial load, the viewer's Next at the end of the
   * list and the "Load more" button can all ask at once. */
  async loadMore(): Promise<boolean> {
    return this.inFlightLoad ?? this.loadPage(this.feedYear, this.endCursor);
  }

  /** One request for a page of the feed: of `year` (null: the whole feed) after the cursor `after`.
   * The rows are appended to the list, or, with `replace`, become the list: the feed restarts from
   * them. A year with no rows leaves the list as it is, and still counts as a success. */
  private loadPage(year: number | null, after: string | null, replace = false): Promise<boolean> {
    this.isLoading.set(true);
    this.inFlightLoad = (async () => {
      try {
        const data = await this.graphql.request<MediasFeedQueryData, MediasFeedQueryVars>(
          MEDIAS_QUERY,
          year === null
            ? { first: PAGE_SIZE, after }
            : { first: PAGE_SIZE, after, filters: { createdYear: year } },
          undefined,
          { anonymous: true },
        );
        const { pageInfo, edges } = data.medias;
        if (replace && edges.length === 0) {
          return true;
        }
        this.feedYear = year;
        this.endCursor = edges.at(-1)?.cursor ?? after;
        let more = pageInfo.hasNextPage;
        if (!more && year !== null) {
          // This year has no more photos: carry on with the next older one, from its first page.
          const older = this.yearCounts().find((count) => count.year < year)?.year;
          if (older !== undefined) {
            this.feedYear = older;
            this.endCursor = null;
            more = true;
          }
        }
        this.hasMore.set(more);
        // Since rosak_backend 7a02ef4 the `medias` order ends in the primary key, so a page no
        // longer repeats a photo; an API without it still can. Keep the first sighting: the grid
        // would show a repeat twice, `track` would see a duplicate key, and Next in the viewer
        // would land on it again.
        this.edges.update((list) => {
          const kept = replace ? [] : list;
          const loaded = new Set(kept.map((e) => e.node.id));
          return [...kept, ...edges.filter((e) => !loaded.has(e.node.id))];
        });
        return true;
      } catch (err) {
        this.toast.error(
          "Couldn't load photos",
          err instanceof Error ? err.message : "Unknown error",
        );
        return false;
      } finally {
        this.isLoading.set(false);
        this.inFlightLoad = undefined;
      }
    })();
    return this.inFlightLoad;
  }

  /** Takes the visitor to `year`. A year the page holds is only scrolled to. Any other costs one
   * request, for the first page of that year: the list restarts there, and "Load more" goes on
   * through the year and then the older ones. The photos newer than it are dropped from the list,
   * and the slider (or a reload) brings them back. */
  async jumpToYear(year: number): Promise<void> {
    this.jumpTargetYear.set(year);
    if (!this._loadedYears().has(year)) {
      this.isJumping.set(true);
      const ok = await this.loadYear(year);
      this.isJumping.set(false);
      if (!this._loadedYears().has(year)) {
        // loadPage has already told the visitor about a failed request; a year with no photos has
        // not been told about.
        if (ok) {
          this.toast.info("No photos", `There are no photos from ${year}.`);
        }
        this.jumpTargetYear.set(null);
        return;
      }
    }
    // A jump can take a moment; if the visitor left /gallery meanwhile, registering a render hook
    // on the destroyed view would throw NG0911.
    if (this.isBrowser && !this.destroyRef.destroyed) {
      // The year's section is rendered by the next change detection (a macrotask away when
      // zoneless), so scrolling any earlier finds nothing.
      afterNextRender(
        () => {
          const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          document
            .getElementById(`gallery-year-${year}`)
            ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        },
        { injector: this.injector },
      );
    }
  }

  /** Loads the first page of `year` as the list. A page already on its way is let finish first,
   * or it would land after the list is replaced and be appended to the new one; it may also bring
   * the year itself, which then needs no request. */
  private async loadYear(year: number): Promise<boolean> {
    while (this.inFlightLoad) {
      await this.inFlightLoad;
    }
    return this._loadedYears().has(year) || this.loadPage(year, null, true);
  }

  /** Opens a shared /gallery/:mediaId link: the one photo is fetched by id and the viewer opens
   * the moment it arrives — on the server too, so the HTML of the link already holds the viewer —
   * while the feed loads on its own. A photo the feed already holds (Back/Forward) opens without
   * a request. Only a missing photo (null) always falls back to /gallery. A failed request does
   * too in the browser, but on the server it keeps the link: the gallery renders without the
   * viewer and the failure goes to the ErrorHandler (GraphQLClient only reports in the browser).
   * The browser asks again on hydration only after a 5xx or timeout. A GraphQL `errors` answer is
   * an HTTP 200 that the transfer cache replays, so the browser fails the same way (the
   * GraphQLClient toast, then a fall back to /gallery). */
  private async openMediaById(id: string): Promise<void> {
    if (this.selectedMedia()?.id === id) {
      return;
    }
    const loaded = this.edges().find((e) => e.node.id === id);
    if (loaded) {
      this.selectedMedia.set(loaded.node);
      return;
    }
    let media: MediaNode | null = null;
    let failure: { error: unknown } | undefined;
    try {
      const data = await this.graphql.request<MediaByIdQueryData, MediaByIdQueryVars>(
        MEDIA_BY_ID_QUERY,
        { id },
        undefined,
        { anonymous: true },
      );
      media = data.media;
    } catch (error) {
      failure = { error };
    }
    if (this.mediaIdParam() !== id) {
      return; // the visitor moved on while it loaded
    }
    if (media) {
      this.selectedMedia.set(media);
      return;
    }
    if (failure && !this.isBrowser) {
      this.errorHandler.handleError(failure.error);
      return;
    }
    // On the server nobody sees a toast (the redirect below answers the request) and it would only
    // pile up in the shared toast state, so — like GraphQLClient — toast in the browser only.
    if (this.isBrowser) {
      if (!failure) {
        this.toast.error(
          "Couldn't find that photo",
          "It may have been removed, or the link is out of date.",
        );
      } else if (!(failure.error instanceof GraphQLRequestError)) {
        // (GraphQLClient has already toasted a GraphQLRequestError.)
        this.toast.error(
          "Couldn't load that photo",
          failure.error instanceof Error
            ? failure.error.message
            : "Check your connection and try again.",
        );
      }
    }
    this.router.navigate(["/gallery"], { replaceUrl: true });
  }
}
