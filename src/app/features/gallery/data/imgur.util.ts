/**
 * Imgur's own URL-suffix convention for pre-sized thumbnails — ported from the old app's
 * @util/imgur.ts. This is not a backend feature: the GraphQL schema returns exactly one URL per
 * image (see the rewrite notes in archive/frontend-map/gallery.md), and this works purely because
 * Imgur's CDN honors a size-letter inserted before the file extension.
 */
export type ImgurThumbSize = "s" | "b" | "t" | "m" | "l" | "h";

/** Every photo the backend serves is `https://i.imgur.com/<id>.<ext>`. The size letter means
 * something only there, so any other URL is passed through untouched. */
const IMGUR_URL_PREFIX = "https://i.imgur.com/";

export function getImgurThumbnail(url: string, size: ImgurThumbSize): string {
  const lastDot = url.lastIndexOf(".");
  if (lastDot === -1 || !url.startsWith(IMGUR_URL_PREFIX)) {
    return url;
  }
  return `${url.slice(0, lastDot)}${size}${url.slice(lastDot)}`;
}

/** The long side, in px, of each size that keeps a photo's shape (`s` and `b` crop to a square). */
const FIT_SIDE = { m: 320, l: 640, h: 1024 } as const;
export type ImgurFitSize = keyof typeof FIT_SIDE;

/**
 * `url` at an Imgur size, or `url` itself when the photo is no bigger than that size. Imgur does not
 * hand a small photo back as it is: it scales it up (a 320 px photo comes back at 1024 px and six
 * times the bytes). A photo with no known size is taken for a big one.
 */
export function imgurFit(url: string, width: number, height: number, size: ImgurFitSize): string {
  const small = width > 0 && height > 0 && Math.max(width, height) <= FIT_SIDE[size];
  return small ? url : getImgurThumbnail(url, size);
}

/**
 * A `srcset` of a photo at the given sizes, for the browser to pick from by the image's slot width
 * and the screen's density; null for a URL that is not Imgur's. Each `w` is the width of the file
 * Imgur serves, not the nominal size: a size is the photo's long side, so a 3:4 photo's `l` is
 * 480 px wide. A size the photo is too small for is the photo's own file (see `imgurFit`) at its own
 * width, and the sizes that collapse into it are listed once.
 */
export function imgurSrcset(
  url: string,
  width: number,
  height: number,
  sizes: readonly ImgurFitSize[],
): string | null {
  if (!url.startsWith(IMGUR_URL_PREFIX)) {
    return null;
  }
  const known = width > 0 && height > 0;
  const longSide = Math.max(width, height);
  const files = new Map<string, number>();
  for (const size of sizes) {
    const side = known ? Math.min(FIT_SIDE[size], longSide) : FIT_SIDE[size];
    files.set(
      imgurFit(url, width, height, size),
      known ? Math.round((width * side) / longSide) : side,
    );
  }
  return Array.from(files, ([file, fileWidth]) => `${file} ${fileWidth}w`).join(", ");
}
