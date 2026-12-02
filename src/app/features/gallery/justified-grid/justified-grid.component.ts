import { Component, computed, input, output } from "@angular/core";
import { MediaNode } from "../data/gallery.queries";
import { ImgurFitSize, imgurFit, imgurSrcset } from "../data/imgur.util";
import { mediaLabel } from "../data/media-label.util";

export const TARGET_ROW_HEIGHT = 220;
const GAP = 6;
/** Shape assumed for a photo that carries no usable width/height: a plain 4:3. */
const FALLBACK_ASPECT = 4 / 3;
/** The sizes a tile chooses from. `l` (640 px) is the cap: a tile is at most a few hundred CSS px
 * wide, and `h` would cost twice the bytes of `l` for a thumbnail. */
const TILE_SIZES: readonly ImgurFitSize[] = ["m", "l"];
const NOT_FOUND = "/image-not-found.png";

/**
 * A Flickr-style justified grid in CSS alone, so the server renders exactly what the client does:
 * no measured width, and no photo waits for hydration. One `flex-wrap` container; each tile's
 * `flex-basis` is its aspect ratio times the target row height and its `flex-grow` is proportional
 * to the aspect ratio, so the browser fits as many tiles per row as the width allows and then
 * stretches that row to the full width at one shared height, every photo keeping its own shape.
 * A `padding-bottom` of 100 / aspect % reserves each tile's height before its image arrives. A
 * trailing spacer with a huge `flex-grow` takes the last, incomplete row's free space, so that row
 * stays at the target height instead of being blown up.
 *
 * Each image offers the browser a `srcset` of Imgur sizes and a `sizes` that is the tile's
 * `flex-basis`, which a tile never goes under (it only grows to fill its row, or shrinks to the
 * page on a narrow screen), so the browser fetches the smallest file that is sharp at that width
 * and the screen's density.
 */
@Component({
  selector: "app-justified-grid",
  template: `
    <div class="flex flex-wrap" [style.gap.px]="GAP">
      @for (tile of tiles(); track tile.item.id; let i = $index) {
        <div
          class="relative"
          [style.flex-grow]="tile.aspect * 100"
          [style.flex-basis.px]="tile.aspect * TARGET_ROW_HEIGHT"
        >
          <div [style.padding-bottom.%]="100 / tile.aspect"></div>
          <button
            type="button"
            class="bg-muted absolute inset-0 block overflow-hidden rounded-lg"
            [attr.aria-label]="tile.label"
            (click)="imageClick.emit(tile.item)"
          >
            <img
              [src]="tile.src"
              [attr.srcset]="tile.srcset"
              [attr.sizes]="tile.srcset ? tile.sizes : null"
              [attr.loading]="i < eagerCount() ? 'eager' : 'lazy'"
              [attr.fetchpriority]="i === 0 && eagerCount() > 0 ? 'high' : null"
              alt=""
              class="size-full object-cover"
              (error)="onImageError($event)"
            />
          </button>
        </div>
      }
      <div class="grow-[1000000]"></div>
    </div>
  `,
})
export class JustifiedGridComponent {
  readonly items = input.required<MediaNode[]>();
  /** How many of the first photos load eagerly (the very first also with high fetch priority) —
   * pass it only to the grid holding the page's top photos (about its first row), which are LCP
   * candidates; every other photo stays lazy. */
  readonly eagerCount = input(0);
  /** Offer the `m` file alone, with no `srcset` of the sharper sizes: for a page that needs the
   * bandwidth for something else, as the one behind a shared photo does. */
  readonly thumbnailsOnly = input(false);
  readonly imageClick = output<MediaNode>();

  protected readonly GAP = GAP;
  protected readonly TARGET_ROW_HEIGHT = TARGET_ROW_HEIGHT;
  protected readonly tiles = computed(() =>
    this.items().map((item) => {
      const aspect = item.width > 0 && item.height > 0 ? item.width / item.height : FALLBACK_ASPECT;
      const basis = Math.round(aspect * TARGET_ROW_HEIGHT);
      const url = item.file?.url;
      return {
        item,
        aspect,
        label: mediaLabel(item),
        src: url ? imgurFit(url, item.width, item.height, "m") : NOT_FOUND,
        srcset:
          url && !this.thumbnailsOnly()
            ? imgurSrcset(url, item.width, item.height, TILE_SIZES)
            : null,
        sizes: `(max-width: ${basis}px) 100vw, ${basis}px`,
      };
    }),
  );

  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement;
    // The placeholder itself failed: setting it again would only fail again, for good.
    if (img.getAttribute("src") === NOT_FOUND) {
      return;
    }
    // A srcset outranks src, so the placeholder would never show with it still there.
    img.removeAttribute("srcset");
    img.src = NOT_FOUND;
  }
}
