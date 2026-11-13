import { Injectable } from "@angular/core";

/** The longest edge, in pixels, of a re-encoded photo. 4096 x 4096 (16.7 MP) is the canvas area
 * older iOS Safari allowed (it logs "Canvas area exceeds the maximum limit" above 16,777,216
 * pixels), and it keeps one retry at a lower quality enough for the picker's 9 MB: in Chromium,
 * uniform RGB noise (the JPEG worst case) at that size is 11.95 MB at quality 0.85 and 8.82 MB at
 * 0.7, and a photo is several times smaller. */
export const MAX_EDGE = 4096;

/**
 * Client-side photo re-encode: PhotoPickerComponent sends a photo over its 9 MB limit through
 * `resizeToSize()` before the photo is queued for upload.
 */
@Injectable({ providedIn: "root" })
export class ImageCompressionService {
  /** Preserves the original JPEG's EXIF (APP1) segment, since canvas re-encoding drops it. Its GPS
   * is removed later, when ImageUploadService sends the file (see stripGps). The Orientation tag is
   * reset to 1: the bitmap was decoded with it already applied to the pixels (see decode), so
   * keeping it would rotate the photo a second time in a viewer that reads EXIF. Resolves to an
   * empty Blob when there is no usable segment (a PNG, or a JPEG with none or cut short) and never
   * waits on bytes that are not there. */
  private async retrieveExif(blob: Blob): Promise<Blob> {
    const SOI = 0xffd8;
    const SOS = 0xffda;
    const APP1 = 0xffe1;
    const EXIF = 0x45786966;

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== SOI) {
      return new Blob();
    }
    let offset = 2;
    // Each marker is read only while its 4 bytes (marker and length) are there.
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      if (marker === SOS || marker >> 8 !== 0xff) {
        break;
      }
      const end = offset + 2 + view.getUint16(offset + 2);
      if (marker === APP1 && offset + 8 <= view.byteLength && view.getUint32(offset + 4) === EXIF) {
        if (end > view.byteLength) {
          break;
        }
        const segment = bytes.slice(offset, end);
        this.resetOrientation(segment);
        return new Blob([segment]);
      }
      offset = end;
    }
    return new Blob();
  }

  /** Sets IFD0's Orientation entry (tag 0x0112) of an APP1 segment to 1, in place. */
  private resetOrientation(segment: Uint8Array): void {
    const TIFF = 10; // marker (2) + length (2) + "Exif\0\0" (6)
    const view = new DataView(segment.buffer);
    if (view.byteLength < TIFF + 8) {
      return;
    }
    const little = view.getUint16(TIFF) === 0x4949; // "II"; "MM" is big-endian
    const ifd = TIFF + view.getUint32(TIFF + 4, little);
    if (ifd + 2 > view.byteLength) {
      return;
    }
    for (let i = 0, count = view.getUint16(ifd, little); i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > view.byteLength) {
        return;
      }
      if (view.getUint16(entry, little) === 0x0112) {
        view.setUint16(entry + 8, 1, little);
        return;
      }
    }
  }

  /** Re-attaches `src`'s Exif to `dest`; the result keeps `dest`'s name. */
  private async copyExif(src: File, dest: File): Promise<File> {
    const exif = await this.retrieveExif(src);
    return new File([dest.slice(0, 2), exif, dest.slice(2)], dest.name, {
      type: "image/jpeg",
    });
  }

  /** Decodes `file` once, upright. `imageOrientation: "from-image"`, the HTML Standard's default,
   * applies the Exif orientation to the pixels, so nothing may rotate them again. An older browser
   * does not know the value and rejects it with a TypeError: it is asked again without it. Any
   * other error (a format the browser cannot decode, such as HEIC) is final.
   * shortcut: the retry trusts the default decode to apply the orientation, and the tag is reset to
   * 1 afterwards. A Safari that ignores the tag when it decodes a Blob (reported for 15.x and 16.1,
   * WebKit bugs 231063 and 223326) gives a sideways photo; read the tag and turn the canvas here if
   * such browsers matter. */
  private async decode(file: File): Promise<ImageBitmap> {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (error) {
      if (error instanceof TypeError) {
        return createImageBitmap(file);
      }
      throw error;
    }
  }

  /** Draws the decoded `file` onto a canvas whose longest edge is at most MAX_EDGE. */
  private async draw(file: File): Promise<HTMLCanvasElement> {
    const bitmap = await this.decode(file);
    try {
      const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("The browser could not allocate a canvas for the image");
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      // The decoded pixels are the big allocation (48 MP is 192 MB): free them now, not at a GC.
      bitmap.close();
    }
  }

  private encode(canvas: HTMLCanvasElement, format: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          // The browser gives up on an image it cannot allocate (a huge canvas, low memory).
          blob ? resolve(blob) : reject(new Error("The browser could not re-encode the image")),
        `image/${format}`,
        quality,
      ),
    );
  }

  /** Decodes the photo once, draws it with its longest edge capped at MAX_EDGE and encodes that
   * canvas once. Only a result still over `maxSizeBytes` is encoded again, from the same canvas,
   * one quality step lower (0.85 to 0.7), and one that is still over rejects. The Exif segment
   * re-attached afterwards (up to 64 KB) comes on top of that size. Rejects too when the browser
   * cannot decode or encode the image. */
  async resizeToSize(
    file: File,
    maxSizeBytes: number,
    quality = 0.85,
    format = "jpeg",
  ): Promise<File> {
    const canvas = await this.draw(file);
    try {
      let blob = await this.encode(canvas, format, quality);
      if (blob.size > maxSizeBytes) {
        blob = await this.encode(canvas, format, quality - 0.15);
        if (blob.size > maxSizeBytes) {
          throw new Error(`The image is still over ${maxSizeBytes} bytes at the lower quality`);
        }
      }
      // The bytes are what the canvas encoded, whatever the source was: a PNG in becomes a JPEG
      // out, and the backend names the stored file by its extension, so `photo.png` becomes
      // `photo.jpg`.
      const name =
        blob.type === "image/jpeg" && !/\.jpe?g$/i.test(file.name)
          ? `${file.name.replace(/\.[^./\\]*$/, "")}.jpg`
          : file.name;
      return await this.copyExif(file, new File([blob], name, { type: blob.type }));
    } finally {
      // iOS Safari keeps a canvas's pixels until a GC, and the picker may compress several photos.
      canvas.width = canvas.height = 0;
    }
  }
}
