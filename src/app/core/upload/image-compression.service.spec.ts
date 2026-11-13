import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_EDGE, ImageCompressionService } from "./image-compression.service";
import { stripGps } from "./strip-gps.util";

/** A decoded 1000 x 1000 image; the canvas below turns every encode into `width * height / 100` bytes. */
const NATURAL = 1000;
const BYTES_PER_PIXEL = 0.01;
/** The quality `resizeToSize` encodes at by default; the fake encoder's size scales with `quality / this`. */
const DEFAULT_QUALITY = 0.85;

/**
 * A big-endian or little-endian Exif TIFF block: IFD0 {Make "Canon", Orientation, GPSInfo} and a GPS
 * IFD {GPSLatitudeRef, GPSLatitude} whose 24 coordinate bytes are all 0xab, so a surviving
 * coordinate is easy to spot.
 */
function exifJpeg(options: {
  orientation: number;
  little?: boolean;
  gps?: boolean;
}): Uint8Array<ArrayBuffer> {
  const { orientation, little = true, gps = true } = options;
  const u16 = (n: number) => (little ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) =>
    (little ? [n, n >> 8, n >> 16, n >> 24] : [n >> 24, n >> 16, n >> 8, n]).map((b) => b & 0xff);
  const ascii = (text: string) => Array.from(text, (ch) => ch.charCodeAt(0));
  const entries = gps ? 3 : 2;
  const makeAt = 8 + 2 + entries * 12 + 4;
  const gpsAt = makeAt + 6;
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8), // IFD0 at 8
    ...u16(entries),
    ...[...u16(0x010f), ...u16(2), ...u32(6), ...u32(makeAt)], // Make: 6 ASCII
    ...[...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0], // Orientation: 1 SHORT
    ...(gps ? [...u16(0x8825), ...u16(4), ...u32(1), ...u32(gpsAt)] : []), // GPSInfo: the GPS IFD
    ...u32(0), // no IFD1
    ...ascii("Canon\0"),
    ...(gps
      ? [
          ...u16(2),
          ...[...u16(1), ...u16(2), ...u32(2), 0x4e, 0, 0, 0], // GPSLatitudeRef "N"
          ...[...u16(2), ...u16(5), ...u32(3), ...u32(gpsAt + 2 + 24 + 4)], // GPSLatitude: 3 RATIONAL
          ...u32(0),
          ...new Array<number>(24).fill(0xab),
        ]
      : []),
  ];
  const app1 = [0xff, 0xe1, ...[(2 + 6 + tiff.length) >> 8, (2 + 6 + tiff.length) & 0xff]];
  return new Uint8Array([
    0xff,
    0xd8,
    ...app1,
    ...ascii("Exif\0\0"),
    ...tiff,
    ...[0xff, 0xdb, 0x00, 0x04, 0x01, 0x02], // a quantisation table, so "no APP1" is not "no segments"
    ...[0xff, 0xda, 0x00, 0x02, 0x12, 0x34, 0xff, 0xd9],
  ]);
}

/** A JPEG with no Exif at all. */
function plainJpeg(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x01, 0x02, 0xff, 0xda, 0x00, 0x02, 0x12, 0x34, 0xff, 0xd9,
  ]);
}

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x48, 0x44, 0x52,
]);

const bytesOf = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** What the canvas encoded: a tiny "JPEG" of `width * height / 100` bytes at the default quality. */
function encoded(
  width: number,
  height: number,
  quality = DEFAULT_QUALITY,
): Uint8Array<ArrayBuffer> {
  const size = width * height * BYTES_PER_PIXEL * (quality / DEFAULT_QUALITY);
  const out = new Uint8Array(Math.max(4, Math.round(size)));
  out.set([0xff, 0xd8], 0);
  out.set([0xff, 0xd9], out.length - 2);
  return out;
}

/** The Orientation of a file built by `exifJpeg`; 1 for any other file. */
function orientationOf(bytes: Uint8Array): number {
  // SOI, the APP1 header, "Exif", the TIFF header, the entry count and the Make entry come first.
  const value = 2 + 4 + 6 + 8 + 2 + 12 + 8;
  const exif = bytes.length > value + 1 && bytes[2] === 0xff && bytes[3] === 0xe1;
  // The SHORT's low byte comes first in a little-endian file, last in a big-endian one.
  return exif ? bytes[value] || bytes[value + 1] : 1;
}

/** A decoded image, as `createImageBitmap` resolves it. */
interface FakeBitmap {
  width: number;
  height: number;
  close: Mock<() => void>;
}

describe("ImageCompressionService", () => {
  let service: ImageCompressionService;
  /** The size the next photo is stored at, before any Exif rotation. */
  let stored: { width: number; height: number };
  /** jsdom has no decoder. This one turns a photo stored sideways unless it is asked for `none`:
   * `from-image` is the HTML Standard's default, so a decode without options turns it too. */
  let decode: Mock<(source: Blob, options?: ImageBitmapOptions) => Promise<FakeBitmap>>;
  /** Every bitmap the decoder handed out. */
  let bitmaps: FakeBitmap[];
  let drawImage: Mock<(...args: unknown[]) => void>;
  /** Every size and quality the canvas was asked to encode, in order. */
  let encodes: { width: number; height: number; quality: number | undefined }[];
  let canvases: HTMLCanvasElement[];

  beforeEach(() => {
    service = new ImageCompressionService();
    stored = { width: NATURAL, height: NATURAL };
    bitmaps = [];
    encodes = [];
    canvases = [];
    drawImage = vi.fn();
    decode = vi.fn(async (source, options) => {
      const turned =
        options?.imageOrientation !== "none" && orientationOf(await bytesOf(source)) >= 5;
      const bitmap = {
        width: turned ? stored.height : stored.width,
        height: turned ? stored.width : stored.height,
        close: vi.fn(),
      };
      bitmaps.push(bitmap);
      return bitmap;
    });
    vi.stubGlobal("createImageBitmap", decode);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
      type?: string,
      quality?: number,
    ) {
      canvases.push(this);
      encodes.push({ width: this.width, height: this.height, quality });
      callback(new Blob([encoded(this.width, this.height, quality)], { type }));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const file = (bytes: Uint8Array<ArrayBuffer>, type = "image/jpeg", name = "train.jpg") =>
    new File([bytes], name, { type, lastModified: 1_700_000_000_000 });

  describe("resizeToSize", () => {
    it("re-attaches a JPEG's Exif segment, Make included, with the Orientation reset to 1", async () => {
      const out = await service.resizeToSize(file(exifJpeg({ orientation: 6 })), 1_000_000);

      const bytes = await bytesOf(out);
      expect(Array.from(bytes.slice(0, 4))).toEqual([0xff, 0xd8, 0xff, 0xe1]);
      expect(text(bytes)).toContain("Exif");
      expect(text(bytes)).toContain("Canon");
      // IFD0 entry 2 is Orientation: 2 (SOI) + 4 (APP1 header) + 6 ("Exif") + 8 (TIFF header) + 2 + 12.
      expect(bytes[2 + 4 + 6 + 8 + 2 + 12 + 8]).toBe(1);
      expect([out.name, out.type]).toEqual(["train.jpg", "image/jpeg"]);
    });

    it("resets a big-endian Orientation too", async () => {
      const out = await service.resizeToSize(
        file(exifJpeg({ orientation: 8, little: false })),
        1_000_000,
      );

      const bytes = await bytesOf(out);
      const entry = 2 + 4 + 6 + 8 + 2 + 12;
      expect(Array.from(bytes.slice(entry + 8, entry + 10))).toEqual([0, 1]);
    });

    it("leaves a GPS-free upload once the send step has cleaned the re-attached Exif", async () => {
      const out = await service.resizeToSize(file(exifJpeg({ orientation: 6 })), 1_000_000);

      const sent = stripGps(await bytesOf(out));

      expect(sent.includes(0xab)).toBe(false);
      expect(text(sent)).toContain("Canon");
    });

    it("adds no segment to a JPEG that has no Exif", async () => {
      const out = await service.resizeToSize(file(plainJpeg()), 1_000_000);

      expect(await bytesOf(out)).toEqual(encoded(NATURAL, NATURAL));
    });

    it("compresses a PNG without Exif, as a JPEG, instead of rejecting", async () => {
      const out = await service.resizeToSize(file(PNG, "image/png", "train.png"), 1_000_000);

      expect(await bytesOf(out)).toEqual(encoded(NATURAL, NATURAL));
      // The bytes are the canvas's JPEG, so the label says so and not "image/png".
      expect(out.type).toBe("image/jpeg");
      // ... and the extension, which the backend stores the file under.
      expect(out.name).toBe("train.jpg");
    });

    it.each([
      ["photo.png", "photo.jpg"],
      ["my.holiday.WEBP", "my.holiday.jpg"],
      ["noextension", "noextension.jpg"],
      ["photo.JPEG", "photo.JPEG"],
    ])("renames %s to %s when the output is a JPEG", async (name, expected) => {
      const out = await service.resizeToSize(file(PNG, "image/png", name), 1_000_000);

      expect(out.name).toBe(expected);
    });

    it.each([
      ["only the SOI marker", exifJpeg({ orientation: 6 }).slice(0, 2)],
      ["a cut inside the APP1 header", exifJpeg({ orientation: 6 }).slice(0, 7)],
      ["a cut inside the APP1 payload", exifJpeg({ orientation: 6 }).slice(0, 40)],
      [
        "a length that runs past the end",
        new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0xff, 0xff, 1, 2]),
      ],
      ["bytes that are not markers", new Uint8Array([0xff, 0xd8, 0x00, 0x11, 0x22, 0x33, 0x44])],
      ["an empty file", new Uint8Array(0)],
    ])("settles for a truncated JPEG (%s) with no Exif in the output", async (_name, bytes) => {
      const out = await service.resizeToSize(file(bytes), 1_000_000);

      expect(await bytesOf(out)).toEqual(encoded(NATURAL, NATURAL));
    });

    it("rejects, and does not hang, when the browser cannot encode the image", async () => {
      vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((callback) =>
        callback(null),
      );

      await expect(service.resizeToSize(file(plainJpeg()), 1_000_000)).rejects.toThrow(
        "could not re-encode",
      );
      // The decoded pixels are freed on the way out, whatever happens next.
      expect(bitmaps[0].close).toHaveBeenCalledOnce();
    });

    describe("decoding", () => {
      it("decodes a phone photo that is stored sideways once, upright, and leaves the Exif Orientation at 1", async () => {
        // Orientation 6: the pixels are stored 1500 x 1000 and the photo is shown 1000 x 1500.
        stored = { width: 1500, height: 1000 };

        const out = await service.resizeToSize(file(exifJpeg({ orientation: 6 })), 1_000_000);

        // The decoder is asked to apply the orientation, and does, once ...
        expect(decode).toHaveBeenCalledOnce();
        expect(decode.mock.calls[0][1]).toEqual({ imageOrientation: "from-image" });
        // ... so the canvas is the upright size and the bitmap goes onto it as it is: no second turn.
        expect(drawImage).toHaveBeenCalledExactlyOnceWith(bitmaps[0], 0, 0, 1000, 1500);
        expect(encodes).toEqual([{ width: 1000, height: 1500, quality: DEFAULT_QUALITY }]);
        // ... and a viewer that reads the re-attached Exif must not turn it again either.
        expect(orientationOf(await bytesOf(out))).toBe(1);
      });

      it("decodes once and frees the bitmap, even when the result needs a second encode", async () => {
        await service.resizeToSize(file(plainJpeg()), 9_000);

        expect(decode).toHaveBeenCalledOnce();
        expect(drawImage).toHaveBeenCalledOnce();
        expect(bitmaps[0].close).toHaveBeenCalledOnce();
      });

      it("decodes again without the orientation option in a browser that rejects its value", async () => {
        decode.mockRejectedValueOnce(
          new TypeError("The provided value 'from-image' is not a valid enum value"),
        );
        const input = file(plainJpeg());

        const out = await service.resizeToSize(input, 1_000_000);

        expect(decode).toHaveBeenCalledTimes(2);
        expect(decode).toHaveBeenNthCalledWith(1, input, { imageOrientation: "from-image" });
        expect(decode).toHaveBeenNthCalledWith(2, input);
        expect(await bytesOf(out)).toEqual(encoded(NATURAL, NATURAL));
      });

      it("turns a sideways photo once also when the browser has to be asked without the option", async () => {
        stored = { width: 1500, height: 1000 };
        decode.mockRejectedValueOnce(
          new TypeError("The provided value 'from-image' is not a valid enum value"),
        );

        const out = await service.resizeToSize(file(exifJpeg({ orientation: 6 })), 1_000_000);

        // The plain decode is upright too, so the bitmap goes onto the canvas as it is, and the
        // Exif that is re-attached says so.
        expect(decode).toHaveBeenCalledTimes(2);
        expect(decode.mock.calls[1]).toHaveLength(1);
        expect(drawImage).toHaveBeenCalledExactlyOnceWith(bitmaps[0], 0, 0, 1000, 1500);
        expect(orientationOf(await bytesOf(out))).toBe(1);
      });

      it("rejects without a second try when the browser cannot decode the photo (HEIC)", async () => {
        decode.mockRejectedValue(
          new DOMException("The source image could not be decoded.", "InvalidStateError"),
        );

        await expect(
          service.resizeToSize(file(plainJpeg(), "image/heic", "IMG_0001.heic"), 1_000_000),
        ).rejects.toThrow("could not be decoded");
        expect(decode).toHaveBeenCalledOnce();
        expect(encodes).toEqual([]);
      });

      it("frees the bitmap and rejects when the browser gives no 2d context", async () => {
        vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);

        await expect(service.resizeToSize(file(plainJpeg()), 1_000_000)).rejects.toThrow(
          "could not allocate a canvas",
        );
        expect(bitmaps[0].close).toHaveBeenCalledOnce();
      });
    });

    describe("size", () => {
      it.each([
        ["a large landscape PNG", 8000, 6000, MAX_EDGE, 3072],
        ["a tall photo", 3000, 9000, 1365, MAX_EDGE],
        ["a photo that is exactly at the cap", MAX_EDGE, 2048, MAX_EDGE, 2048],
        ["a small photo, which is not enlarged", 800, 600, 800, 600],
      ])("draws %s, %i x %i, at %i x %i", async (_name, w, h, cw, ch) => {
        stored = { width: w, height: h };

        const out = await service.resizeToSize(file(PNG, "image/png", "scan.png"), 9_000_000);

        expect(drawImage).toHaveBeenCalledExactlyOnceWith(bitmaps[0], 0, 0, cw, ch);
        expect(encodes).toEqual([{ width: cw, height: ch, quality: DEFAULT_QUALITY }]);
        expect(await bytesOf(out)).toEqual(encoded(cw, ch));
        expect([out.name, out.type]).toEqual(["scan.jpg", "image/jpeg"]);
      });

      it("encodes once when the photo already fits", async () => {
        await service.resizeToSize(file(plainJpeg()), 1_000_000);

        expect(encodes).toEqual([{ width: NATURAL, height: NATURAL, quality: DEFAULT_QUALITY }]);
      });

      it("encodes again, one quality step lower and from the same canvas, when the first is over the limit", async () => {
        const limit = 9_000; // the first encode is 10,000 bytes, the second 8,235

        const out = await service.resizeToSize(file(plainJpeg()), limit);

        expect(encodes).toHaveLength(2);
        expect(encodes.map(({ width, height }) => [width, height])).toEqual([
          [NATURAL, NATURAL],
          [NATURAL, NATURAL],
        ]);
        expect(encodes[0].quality).toBe(DEFAULT_QUALITY);
        expect(encodes[1].quality).toBeCloseTo(0.7);
        expect(canvases[1]).toBe(canvases[0]);
        expect(out.size).toBe(8_235);
        expect(out.size).toBeLessThanOrEqual(limit);
      });

      it("counts the limit without the re-attached Exif segment", async () => {
        const input = exifJpeg({ orientation: 1, gps: false });
        const exifSize = ((input[4] << 8) | input[5]) + 2; // APP1 length field, plus the marker

        const out = await service.resizeToSize(file(input), 10_000);

        expect(encodes).toHaveLength(1);
        expect(out.size).toBe(10_000 + exifSize);
      });

      it("rejects when even the lower quality is over the limit", async () => {
        await expect(service.resizeToSize(file(plainJpeg()), 5_000)).rejects.toThrow(
          "still over 5000 bytes",
        );
        expect(encodes).toHaveLength(2);
        expect(decode).toHaveBeenCalledOnce();
      });

      it("empties its canvas when it is done, and when it fails", async () => {
        await service.resizeToSize(file(plainJpeg()), 9_000);
        await expect(service.resizeToSize(file(plainJpeg()), 5_000)).rejects.toThrow();

        expect(canvases).toHaveLength(4);
        expect(canvases.map(({ width, height }) => width + height)).toEqual([0, 0, 0, 0]);
      });
    });
  });
});
