import { Component, computed, effect, inject, model, signal } from "@angular/core";
import { HlmButton } from "../../../../ui/button/button";
import { ImageCompressionService } from "../../../../core/upload/image-compression.service";
import { ImageFile } from "../../../../core/upload/image-file";

const MAX_BYTES = 9e6;

/** Attach-photos widget for the report form, ported from @ui/spotting/form-upload. */
@Component({
  selector: "app-photo-picker",
  imports: [HlmButton],
  template: `
    <input
      #fileInput
      type="file"
      accept="image/*"
      multiple
      class="hidden"
      (change)="_onFilesPicked($event)"
    />
    <div class="flex flex-wrap gap-2">
      @for (image of files(); track image.file.name) {
        <div class="relative size-20 overflow-hidden rounded-lg border">
          @if (image.previewUrl) {
            <img [src]="image.previewUrl" class="size-full object-cover" alt="" />
          }
          <button
            type="button"
            class="bg-background/80 absolute top-0.5 right-0.5 rounded-full p-0.5 text-xs"
            (click)="_remove(image)"
          >
            ✕
          </button>
        </div>
      }
      <button
        hlmBtn
        type="button"
        variant="outline"
        class="size-20 text-2xl"
        (click)="fileInput.click()"
        title="Add photo"
        aria-label="Add photo"
      >
        +
      </button>
    </div>
  `,
})
export class PhotoPickerComponent {
  readonly files = model<ImageFile[]>([]);

  private readonly compression = inject(ImageCompressionService);

  /** How many photos are still being compressed. Callers (report-form, incident-card) check
   * `isCompressing()` before queuing an upload: `_onFilesPicked` only ever updates `files` with
   * a *new* object once compression finishes (line ~72), never mutates the original `entry` in
   * place — a caller that already captured that stale, pre-compression object into the upload
   * queue (by reading `files()` while this was still running) would be holding a reference
   * nothing will ever finish updating, since ImageUploadService's own retry check tests that
   * exact object's `isCompressed` flag, not whatever `files()` says now. */
  private readonly _compressingCount = signal(0);
  readonly isCompressing = computed(() => this._compressingCount() > 0);

  constructor() {
    // Each preview URL pins the original, full-size file in memory until it is revoked, so revoke
    // it when its photo leaves the list: removed here, or the host reset its form (the report sheet
    // closing, Clear form, a submit). shortcut: a photo still listed when the picker is destroyed
    // keeps its URL, because a host can re-create the picker over the same list (incident-card's
    // collapsible photo section); revoke in a host that drops such a list after the picker is gone.
    let listed: ImageFile[] = [];
    effect(() => {
      const next = this.files();
      const kept = new Set(next.map((image) => image.previewUrl));
      for (const image of listed) {
        if (image.previewUrl && !kept.has(image.previewUrl)) {
          URL.revokeObjectURL(image.previewUrl);
        }
      }
      listed = next;
    });
  }

  protected async _onFilesPicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = "";

    for (const file of picked) {
      // Some desktop browsers give HEIC/HEIF no MIME type; the dialog is already filtered by
      // accept="image/*".
      if (file.type && !file.type.startsWith("image/")) {
        continue;
      }
      const entry: ImageFile = {
        file,
        previewUrl: URL.createObjectURL(file),
        toCompress: file.size > MAX_BYTES,
        isCompressed: false,
      };
      this.files.update((list) => [...list, entry]);

      if (entry.toCompress) {
        this._compressingCount.update((n) => n + 1);
        try {
          const compressed = await this.compression.resizeToSize(file, MAX_BYTES);
          this.files.update((list) =>
            list.map((f) => (f === entry ? { ...f, file: compressed, isCompressed: true } : f)),
          );
        } catch {
          // The browser cannot decode this format (e.g. HEIC), or cannot bring the photo under the
          // limit: upload the original as it is.
          this.files.update((list) =>
            list.map((f) => (f === entry ? { ...f, toCompress: false } : f)),
          );
        } finally {
          this._compressingCount.update((n) => n - 1);
        }
      }
    }
  }

  protected _remove(image: ImageFile): void {
    this.files.update((list) => list.filter((f) => f !== image));
  }
}
