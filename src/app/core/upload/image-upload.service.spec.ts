import { TestBed } from "@angular/core/testing";
import {
  HttpClient,
  HttpErrorResponse,
  HttpResponse,
  provideHttpClient,
} from "@angular/common/http";
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { PLATFORM_ID } from "@angular/core";
import { Observable, of, throwError } from "rxjs";
import { ImageUploadService, UPLOAD_ERROR_REPORTER } from "./image-upload.service";
import { ImageFile } from "./image-file";
import { loadAllPendingUploads, savePendingUpload } from "./upload-queue-db";
import { environment } from "../../../environments/environment";
import { ToastService } from "../../ui/toast/toast.service";

/**
 * jsdom has no IndexedDB, so the real `deletePendingUpload` rejects when its
 * transaction errors. The fake below lets `loadAllPendingUploads` (readonly)
 * succeed but, by default, makes `deletePendingUpload` (readwrite) fail; with
 * `failDelete: false` a delete removes the record. A relative `vi.mock`
 * cannot be used here — the Angular unit-test builder throws on relative mocks.
 *
 * `deleteDatabase` is stubbed too: other specs in the same bundle import
 * firebase/app+auth, whose persistence calls it on the shared globalThis mock.
 */
function installIndexedDbMock({ failDelete = true } = {}): void {
  let nextId = 1;
  const store = new Map<number, unknown>();

  class FakeRequest {
    result: unknown;
    onsuccess: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(result: unknown, fail = false) {
      this.result = result;
      queueMicrotask(() => (fail ? this.onerror?.() : this.onsuccess?.()));
    }
  }

  class FakeObjectStore {
    constructor(private readonly failDelete: boolean) {}
    add(item: unknown): FakeRequest {
      const id = nextId++;
      store.set(id, item);
      return new FakeRequest(id);
    }
    getAll(): FakeRequest {
      return new FakeRequest([...store.values()]);
    }
    delete(id: number): FakeRequest {
      if (!this.failDelete) {
        store.delete(id);
      }
      return new FakeRequest(undefined, this.failDelete);
    }
  }

  class FakeTransaction {
    store = new FakeObjectStore(false);
    oncomplete: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(failDelete: boolean) {
      this.store = new FakeObjectStore(failDelete);
      queueMicrotask(() => (failDelete ? this.onerror?.() : this.oncomplete?.()));
    }
    objectStore(): FakeObjectStore {
      return this.store;
    }
  }

  class FakeDB {
    createObjectStore(): FakeObjectStore {
      return new FakeObjectStore(false);
    }
    transaction(_name: string, mode: string): FakeTransaction {
      return new FakeTransaction(failDelete && mode === "readwrite");
    }
    close(): void {}
  }

  // Real IndexedDB returns a NEW request per `open()`; reusing one would fire its success
  // handler only once and hang the second `openDb()` (e.g. from deletePendingUpload).
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
    open: () => {
      const db = new FakeDB();
      const openRequest = {
        result: db,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
      };
      queueMicrotask(() => {
        openRequest.onupgradeneeded?.();
        openRequest.onsuccess?.();
      });
      return openRequest;
    },
    deleteDatabase: () => {
      const request = {
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  };
}

/**
 * A little-endian Exif JPEG: IFD0 {Make "Canon", GPSInfo} and a GPS IFD {GPSLatitudeRef,
 * GPSLatitude} whose 24 coordinate bytes are all 0xab, so a surviving coordinate is easy to spot.
 */
function jpegWithGps(): Uint8Array<ArrayBuffer> {
  const ascii = (text: string) => Array.from(text, (ch) => ch.charCodeAt(0));
  const tiff = [
    ...[0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00], // "II", 42, IFD0 at 8
    ...[0x02, 0x00], // IFD0: 2 entries
    ...[0x0f, 0x01, 0x02, 0x00, 0x06, 0x00, 0x00, 0x00, 38, 0x00, 0x00, 0x00], // Make: 6 ASCII at 38
    ...[0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 44, 0x00, 0x00, 0x00], // GPSInfo: GPS IFD at 44
    ...[0x00, 0x00, 0x00, 0x00], // no IFD1
    ...ascii("Canon\0"), // 38
    ...[0x02, 0x00], // GPS IFD at 44: 2 entries
    ...[0x01, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x4e, 0x00, 0x00, 0x00], // GPSLatitudeRef "N"
    ...[0x02, 0x00, 0x05, 0x00, 0x03, 0x00, 0x00, 0x00, 74, 0x00, 0x00, 0x00], // GPSLatitude: 3 RATIONAL at 74
    ...[0x00, 0x00, 0x00, 0x00],
    ...new Array<number>(24).fill(0xab), // 74: the coordinates
  ];
  const app1 = [0xff, 0xe1, 0x00, 2 + 6 + tiff.length, ...ascii("Exif\0\0"), ...tiff];
  return new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda, 0x00, 0x02, 0x12, 0x34, 0xff, 0xd9]);
}

describe("ImageUploadService", () => {
  let reportError: ReturnType<typeof vi.fn>;
  let toast: { info: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    reportError = vi.fn();
    toast = { info: vi.fn() };
    installIndexedDbMock();
    TestBed.configureTestingModule({
      providers: [
        ImageUploadService,
        { provide: PLATFORM_ID, useValue: "browser" },
        {
          provide: HttpClient,
          useValue: {
            post: vi.fn().mockReturnValue(of(new HttpResponse({ status: 200 }))),
          },
        },
        { provide: UPLOAD_ERROR_REPORTER, useValue: reportError },
        { provide: ToastService, useValue: toast },
      ],
    });
  });

  it("routes deletePendingUpload failure to the error reporter", async () => {
    const service = TestBed.inject(ImageUploadService);
    (service as unknown as { pendingUploads: unknown[] }).pendingUploads = [
      {
        type: "SPOTTING_EVENT",
        relatedId: 1,
        file: { file: new File([], "x.png"), toCompress: false, isCompressed: true },
        dbId: 1,
      },
    ];
    await (service as unknown as { triggerUpload: () => Promise<void> }).triggerUpload();
    // triggerUpload() awaits the IndexedDB cleanup, so the failure report has
    // fired by the time it resolves — no polling needed.
    expect(reportError).toHaveBeenCalled();
  });

  describe("GPS stripping", () => {
    const queue = (service: ImageUploadService, file: File): void => {
      (service as unknown as { pendingUploads: unknown[] }).pendingUploads = [
        {
          type: "SPOTTING_EVENT",
          relatedId: 1,
          file: { file, toCompress: false, isCompressed: true },
        },
      ];
    };
    const trigger = (service: ImageUploadService): Promise<void> =>
      (service as unknown as { triggerUpload: () => Promise<void> }).triggerUpload();
    const sentImages = (): File[] =>
      (TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>).mock.calls.map(
        ([, body]) => (body as FormData).get("image") as File,
      );

    it("sends a JPEG without its GPS and keeps its name, type and lastModified", async () => {
      const service = TestBed.inject(ImageUploadService);
      queue(
        service,
        new File([jpegWithGps()], "train.jpg", {
          type: "image/jpeg",
          lastModified: 1_700_000_000_000,
        }),
      );

      await trigger(service);

      const [sent] = sentImages();
      const bytes = new Uint8Array(await sent.arrayBuffer());
      expect(bytes.includes(0xab)).toBe(false);
      expect(String.fromCharCode(...bytes)).toContain("Canon");
      expect([sent.name, sent.type, sent.lastModified]).toEqual([
        "train.jpg",
        "image/jpeg",
        1_700_000_000_000,
      ]);
    });

    it("sends a file that is not a JPEG exactly as it is", async () => {
      const service = TestBed.inject(ImageUploadService);
      const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xe1])], "map.png", {
        type: "image/png",
      });
      queue(service, png);

      await trigger(service);

      expect(sentImages()).toHaveLength(1);
      expect(sentImages()[0]).toBe(png);
    });

    it("also cleans a photo resumed from the IndexedDB queue", async () => {
      // Queued by an older build, so it was saved with its GPS and is only cleaned at send time.
      await savePendingUpload({
        relatedId: 7,
        type: "SPOTTING_EVENT",
        file: new File([jpegWithGps()], "old.jpg", { type: "image/jpeg" }),
      });
      const service = TestBed.inject(ImageUploadService);
      await vi.waitFor(() => expect(service.pendingCount()).toBe(1));

      await trigger(service);

      const [sent] = sentImages();
      expect(new Uint8Array(await sent.arrayBuffer()).includes(0xab)).toBe(false);
    });

    it("retries with the cleaned file, not the original", async () => {
      const service = TestBed.inject(ImageUploadService);
      (TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>).mockReturnValueOnce(
        throwError(() => new Error("offline")),
      );
      queue(service, new File([jpegWithGps()], "train.jpg", { type: "image/jpeg" }));

      await trigger(service);
      await trigger(service);

      const [first, second] = sentImages();
      expect(second).toBe(first);
      expect(new Uint8Array(await second.arrayBuffer()).includes(0xab)).toBe(false);
    });

    it("reads a file without GPS once across retries", async () => {
      const service = TestBed.inject(ImageUploadService);
      (TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>).mockReturnValueOnce(
        throwError(() => new Error("offline")),
      );
      const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "map.png", {
        type: "image/png",
      });
      const read = vi.spyOn(png, "arrayBuffer");
      queue(service, png);

      await trigger(service);
      await trigger(service);

      expect(sentImages()).toHaveLength(2);
      expect(sentImages()[1]).toBe(png);
      expect(read).toHaveBeenCalledTimes(1);
    });

    it("re-queues a file it cannot read instead of sending it raw or losing it", async () => {
      const service = TestBed.inject(ImageUploadService);
      const file = new File([jpegWithGps()], "train.jpg", { type: "image/jpeg" });
      const read = vi.spyOn(file, "arrayBuffer").mockRejectedValueOnce(new Error("read failed"));
      queue(service, file);

      await trigger(service);

      expect(TestBed.inject(HttpClient).post).not.toHaveBeenCalled();
      expect(service.pendingCount()).toBe(1);

      await trigger(service);

      expect(read).toHaveBeenCalledTimes(2);
      const [sent] = sentImages();
      expect(new Uint8Array(await sent.arrayBuffer()).includes(0xab)).toBe(false);
    });
  });

  describe("a photo held for review", () => {
    const post = () => TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>;
    /** What the endpoint answers: this body for a held photo, an empty one (`null`) otherwise. */
    const HELD = { status: "AWAITING_REVIEW" };
    const send = async (names: string[]): Promise<void> => {
      const service = TestBed.inject(ImageUploadService);
      (service as unknown as { pendingUploads: unknown[] }).pendingUploads = names.map((name) => ({
        type: "INCIDENT_CALENDAR_INCIDENT",
        relatedId: 1,
        file: {
          file: new File(["bytes"], name, { type: "image/jpeg" }),
          toCompress: false,
          isCompressed: true,
        },
      }));
      await (service as unknown as { triggerUpload: () => Promise<void> }).triggerUpload();
    };

    it("says once that the photo will show after a moderator checks it", async () => {
      post().mockReturnValue(of(HELD));

      await send(["a.jpg"]);

      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        "Photo sent",
        "It will show after a moderator checks it.",
      );
      expect(TestBed.inject(ImageUploadService).pendingCount()).toBe(0);
    });

    it("says it once for a batch, counting only the held photos", async () => {
      post().mockImplementation((_url: string, body: FormData) =>
        of((body.get("image") as File).name === "b.jpg" ? null : HELD),
      );

      await send(["a.jpg", "b.jpg", "c.jpg"]);

      expect(toast.info).toHaveBeenCalledExactlyOnceWith(
        "2 photos sent",
        "They will show after a moderator checks them.",
      );
    });

    it("says nothing about an ordinary upload, whose answer is empty", async () => {
      post().mockReturnValue(of(null));

      await send(["a.jpg"]);

      expect(toast.info).not.toHaveBeenCalled();
    });
  });

  describe("concurrency", () => {
    const limit = environment.upload.concurrency;
    const ok = () => of(new HttpResponse({ status: 200 }));
    const post = () => TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>;
    const queue = (service: ImageUploadService, names: string[]): void => {
      (service as unknown as { pendingUploads: unknown[] }).pendingUploads = names.map((name) => ({
        type: "SPOTTING_EVENT",
        relatedId: 1,
        file: {
          file: new File(["bytes"], name, { type: "image/jpeg" }),
          toCompress: false,
          isCompressed: true,
        },
      }));
    };
    const trigger = (service: ImageUploadService): Promise<void> =>
      (service as unknown as { triggerUpload: () => Promise<void> }).triggerUpload();
    const sentNames = (): string[] =>
      post().mock.calls.map(([, body]) => ((body as FormData).get("image") as File).name);

    it("sends at most environment.upload.concurrency photos at once, the next as a slot frees up", async () => {
      const service = TestBed.inject(ImageUploadService);
      const finish: (() => void)[] = [];
      post().mockImplementation(
        () =>
          new Observable((subscriber) => {
            finish.push(() => {
              subscriber.next(new HttpResponse({ status: 200 }));
              subscriber.complete();
            });
          }),
      );
      queue(
        service,
        Array.from({ length: limit + 2 }, (_, i) => `p${i}.jpg`),
      );

      const done = trigger(service);
      await vi.waitFor(() => expect(post()).toHaveBeenCalledTimes(limit));
      // Give a slot that should not exist the chance to start.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(post()).toHaveBeenCalledTimes(limit);

      finish[0]();
      await vi.waitFor(() => expect(post()).toHaveBeenCalledTimes(limit + 1));
      finish[1]();
      await vi.waitFor(() => expect(post()).toHaveBeenCalledTimes(limit + 2));
      for (const release of finish.slice(2)) {
        release();
      }
      await done;

      expect(post()).toHaveBeenCalledTimes(limit + 2);
      expect(service.pendingCount()).toBe(0);
    });

    it("keeps sending the other photos when one fails, and queues only the failed one again", async () => {
      const service = TestBed.inject(ImageUploadService);
      post().mockImplementation((_url: string, body: FormData) =>
        (body.get("image") as File).name === "b.jpg"
          ? throwError(() => new Error("offline"))
          : ok(),
      );
      queue(service, ["a.jpg", "b.jpg", "c.jpg"]);

      await trigger(service);

      expect(sentNames().sort()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
      expect(service.pendingCount()).toBe(1);
      expect(
        (service as unknown as { pendingUploads: { file: ImageFile }[] }).pendingUploads.map(
          (entry) => entry.file.file.name,
        ),
      ).toEqual(["b.jpg"]);
    });
  });

  describe("the queue", () => {
    const READY = (file: File): ImageFile => ({ file, toCompress: false, isCompressed: true });
    const post = () => TestBed.inject(HttpClient).post as ReturnType<typeof vi.fn>;
    const photo = (name = "train.jpg") => new File(["bytes"], name, { type: "image/jpeg" });

    beforeEach(() => {
      // The queue ticks once a second: fake time makes a tick exact.
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("posts a photo as multipart form data with its owner and its type", async () => {
      const service = TestBed.inject(ImageUploadService);
      const file = photo();

      service.addToQueue(7, READY(file), "SPOTTING_EVENT");
      await vi.advanceTimersByTimeAsync(1000);

      expect(post()).toHaveBeenCalledTimes(1);
      const [url, body, options] = post().mock.calls[0];
      expect(url).toBe(`${environment.backendUrl}upload/`);
      expect((body as FormData).get("related_id")).toBe("7");
      expect((body as FormData).get("upload_type")).toBe("SPOTTING_EVENT");
      expect(((body as FormData).get("image") as File).name).toBe("train.jpg");
      // The viewer's token is the auth interceptor's (core/http/auth.interceptor.spec.ts).
      expect(options).toBeUndefined();
    });

    it("counts the queue down as photos go out, and stops its timer once it is empty", async () => {
      const service = TestBed.inject(ImageUploadService);

      service.addToQueue(1, READY(photo("a.jpg")), "SPOTTING_EVENT");
      service.addToQueue(1, READY(photo("b.jpg")), "SPOTTING_EVENT");
      expect([service.pendingCount(), service.totalCount(), service.percentUploaded()]).toEqual([
        2, 2, 0,
      ]);
      await vi.advanceTimersByTimeAsync(1000);

      expect([service.pendingCount(), service.totalCount(), service.percentUploaded()]).toEqual([
        0, 2, 100,
      ]);
      expect(vi.getTimerCount()).toBe(0);
    });

    // Pins today's behaviour: a failed photo is sent again, with no backoff and no giving up. The
    // time advanced is generous so that adding a backoff (F045) does not fail this test.
    it("keeps a photo whose upload failed and sends it again", async () => {
      const service = TestBed.inject(ImageUploadService);
      post().mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));

      service.addToQueue(1, READY(photo()), "SPOTTING_EVENT");
      await vi.advanceTimersByTimeAsync(1000);
      expect(service.pendingCount()).toBe(1);
      expect(service.percentUploaded()).toBe(0);

      await vi.advanceTimersByTimeAsync(30_000);

      expect(post()).toHaveBeenCalledTimes(2);
      expect(service.pendingCount()).toBe(0);
      expect(service.percentUploaded()).toBe(100);
    });

    it("holds a photo that is still compressing until it is ready, and does not save it to IndexedDB", async () => {
      const service = TestBed.inject(ImageUploadService);
      const compressing: ImageFile = { file: photo(), toCompress: true, isCompressed: false };
      const queue = () =>
        (service as unknown as { pendingUploads: { dbId?: number }[] }).pendingUploads;

      service.addToQueue(1, compressing, "SPOTTING_EVENT");
      service.addToQueue(1, READY(photo("b.jpg")), "SPOTTING_EVENT");
      await vi.advanceTimersByTimeAsync(0);
      // Only the ready photo has a record.
      expect(queue().map((entry) => typeof entry.dbId)).toEqual(["undefined", "number"]);

      await vi.advanceTimersByTimeAsync(3000);
      expect(post()).toHaveBeenCalledTimes(1);
      expect(service.pendingCount()).toBe(1);

      compressing.isCompressed = true;
      await vi.advanceTimersByTimeAsync(1000);

      expect(post()).toHaveBeenCalledTimes(2);
      expect(service.pendingCount()).toBe(0);
    });

    it("reports a photo it could not save to IndexedDB and still uploads it", async () => {
      const service = TestBed.inject(ImageUploadService);
      const failure = new DOMException("quota", "QuotaExceededError");
      vi.stubGlobal("indexedDB", {
        open: () => {
          const request = { error: failure, onerror: null as (() => void) | null };
          queueMicrotask(() => request.onerror?.());
          return request;
        },
      });

      service.addToQueue(1, READY(photo()), "SPOTTING_EVENT");
      await vi.advanceTimersByTimeAsync(1000);

      expect(reportError).toHaveBeenCalledWith(failure);
      expect(post()).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * The same queue over Angular's own HttpClient and its testing backend, so each answer reaches the
 * service in the shape the browser hands it over: an empty 201 body as `null`, an error status as
 * an `HttpErrorResponse`. The specs above mock `HttpClient.post` and would pass a misread answer.
 */
describe("ImageUploadService over HTTP", () => {
  const URL = `${environment.backendUrl}upload/`;
  let http: HttpTestingController;
  let reportError: ReturnType<typeof vi.fn>;
  let toast: { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    // The queue ticks once a second: fake time makes a tick exact.
    vi.useFakeTimers();
    installIndexedDbMock({ failDelete: false });
    reportError = vi.fn();
    toast = { info: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: "browser" },
        { provide: UPLOAD_ERROR_REPORTER, useValue: reportError },
        { provide: ToastService, useValue: toast },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const uploads = () => TestBed.inject(ImageUploadService);

  /** Queues ready photos the way the pickers do, and lets the queue's next tick send them. */
  async function send(...names: string[]): Promise<TestRequest[]> {
    for (const name of names) {
      const file = new File(["bytes"], name, { type: "image/jpeg" });
      uploads().addToQueue(
        7,
        { file, toCompress: false, isCompressed: true },
        "INCIDENT_CALENDAR_INCIDENT",
      );
    }
    await vi.advanceTimersByTimeAsync(1000);
    // With any photo still waiting from before: those are in the batch too.
    return http.match(URL);
  }

  /** Lets the batch finish once its answers are in. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const created = { status: 201, statusText: "Created" };

  it("posts the photo as multipart form data to the upload endpoint", async () => {
    const [request] = await send("train.jpg");

    expect(request.request.method).toBe("POST");
    const body = request.request.body as FormData;
    expect(body.get("related_id")).toBe("7");
    expect(body.get("upload_type")).toBe("INCIDENT_CALENDAR_INCIDENT");
    expect((body.get("image") as File).name).toBe("train.jpg");
    request.flush(null, created);
    await settle();
  });

  it("takes a 201 with an empty body as sent: no toast, its record deleted, the queue stopped", async () => {
    const [request] = await send("train.jpg");

    request.flush(null, created);
    await settle();

    expect(uploads().pendingCount()).toBe(0);
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(await loadAllPendingUploads()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes a 201 with AWAITING_REVIEW as held for review, and says so once", async () => {
    const [request] = await send("train.jpg");

    request.flush({ status: "AWAITING_REVIEW" }, created);
    await settle();

    expect(uploads().pendingCount()).toBe(0);
    expect(toast.info).toHaveBeenCalledExactlyOnceWith(
      "Photo sent",
      "It will show after a moderator checks it.",
    );
    expect(await loadAllPendingUploads()).toEqual([]);
  });

  it.each<[string, (request: TestRequest) => void]>([
    ["a 500", (r) => r.flush("Server Error", { status: 500, statusText: "Internal Server Error" })],
    ["a 401", (r) => r.flush("", { status: 401, statusText: "Unauthorized" })],
    ["a 403", (r) => r.flush("", { status: 403, statusText: "Forbidden" })],
    ["a lost connection", (r) => r.error(new ProgressEvent("error"))],
    // A missing route or a proxy answers 404 with a page: not the upload view's "gone".
    [
      "a 404 with a page",
      (r) => r.flush("<h1>Not Found</h1>", { status: 404, statusText: "Not Found" }),
    ],
  ])("keeps a photo after %s and sends it again on the next tick", async (_label, fail) => {
    const [first] = await send("train.jpg");

    fail(first);
    await settle();

    expect(uploads().pendingCount()).toBe(1);
    expect(await loadAllPendingUploads()).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne(URL).flush(null, created);
    await settle();

    expect(uploads().pendingCount()).toBe(0);
    expect(await loadAllPendingUploads()).toEqual([]);
  });

  describe("an answer that sending again cannot change", () => {
    // What the upload view answers when the incident or spotting is gone: no body.
    const gone = (r: TestRequest) => r.flush(null, { status: 404, statusText: "Not Found" });
    // What nginx answers for a body over its limit, before the backend sees it.
    const tooLarge = (r: TestRequest) =>
      r.flush("<html><center><h1>413 Request Entity Too Large</h1></center></html>", {
        status: 413,
        statusText: "Request Entity Too Large",
      });

    it.each([
      ["404", gone, "The incident or spotting it was for no longer exists."],
      ["413", tooLarge, "The photo is too large."],
    ])(
      "drops a photo refused with a %s, deletes its record and says so",
      async (_s, refuse, why) => {
        const [request] = await send("train.jpg");

        refuse(request);
        await settle();

        expect(uploads().pendingCount()).toBe(0);
        expect(uploads().percentUploaded()).toBe(100);
        expect(await loadAllPendingUploads()).toEqual([]);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith("Photo not sent", why);
        // Never sent again: the queue has stopped.
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(30_000);
        http.expectNone(URL);
      },
    );

    it.each([
      ["404", gone, "The incidents or spottings they were for no longer exist."],
      ["413", tooLarge, "The photos are too large."],
    ])("says it once for a batch with %s answers, counting them", async (_s, refuse, why) => {
      const requests = await send("a.jpg", "b.jpg", "c.jpg");

      refuse(requests[0]);
      requests[1].flush(null, created);
      refuse(requests[2]);
      await settle();

      expect(toast.error).toHaveBeenCalledExactlyOnceWith("2 photos not sent", why);
      expect(uploads().pendingCount()).toBe(0);
      expect(await loadAllPendingUploads()).toEqual([]);
    });

    it("gives each reason its own toast in a batch that has both", async () => {
      const [first, second] = await send("a.jpg", "b.jpg");

      gone(first);
      tooLarge(second);
      await settle();

      expect(toast.error.mock.calls).toEqual([
        ["Photo not sent", "The incident or spotting it was for no longer exists."],
        ["Photo not sent", "The photo is too large."],
      ]);
    });
  });

  // The nav reads it to skip "All your photos have been uploaded" after such a run.
  describe("the count of photos held or refused", () => {
    it("counts this run's held and refused photos, and starts over with the next run", async () => {
      const [held, sent, refused] = await send("a.jpg", "b.jpg", "c.jpg");
      held.flush({ status: "AWAITING_REVIEW" }, created);
      sent.flush(null, created);
      refused.flush(null, { status: 404, statusText: "Not Found" });
      await settle();

      expect(uploads().heldOrRefusedCount()).toBe(2);

      const [next] = await send("d.jpg");
      expect(uploads().heldOrRefusedCount()).toBe(0);
      next.flush(null, created);
      await settle();
      expect(uploads().heldOrRefusedCount()).toBe(0);
    });

    it("keeps counting while a photo of the run still waits, whatever is queued meanwhile", async () => {
      const [held, failed] = await send("a.jpg", "b.jpg");
      held.flush({ status: "AWAITING_REVIEW" }, created);
      failed.flush("", { status: 503, statusText: "Service Unavailable" });
      await settle();

      const requests = await send("c.jpg");
      expect(requests).toHaveLength(2);
      const [retried, added] = requests;
      expect(uploads().heldOrRefusedCount()).toBe(1);
      retried.flush(null, created);
      added.flush(null, created);
      await settle();

      expect(uploads().pendingCount()).toBe(0);
      expect(uploads().heldOrRefusedCount()).toBe(1);
    });
  });
});
