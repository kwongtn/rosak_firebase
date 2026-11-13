import type { Page, Request } from "@playwright/test";

import { loginAs } from "./helpers/auth";
import { expectNoNewAxeViolations } from "./helpers/axe";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import { dayKey, LINE, vehicle, vehicleType, yearKey } from "./helpers/spotting-fixtures";

/**
 * The main contribution journey: report a spotting from the vehicle page's sheet, photo included.
 * The mutation goes through the mock GraphQL server (and must carry the viewer's token, see
 * helpers/auth.ts); the photo is queued and POSTed to the REST upload endpoint, which the spec
 * routes itself so it can read the multipart body.
 */

const NEW_EVENT_ID = 4242;
const VEHICLE = vehicle("1", "101");

const STUBS = {
  Lines: { lines: [LINE] },
  VehicleTypesByLine: { vehicleTypes: [vehicleType("t1", "T1", "Type One", [VEHICLE])] },
  VehicleHeader: { vehicles: [VEHICLE] },
  VehicleSpottingHistory: { vehicles: [{ spottings: [] }] },
  VehicleIncidentsByVehicle: { vehicleIncidents: [] },
  VehicleEvents: { events: [] },
  LinesAndVehicles: {
    lines: [
      {
        ...LINE,
        vehicleTypes: [
          {
            id: "t1",
            internalName: "T1",
            displayName: "Type One",
            vehicles: [{ id: "1", identificationNo: "101", status: "IN_SERVICE" }],
          },
        ],
      },
    ],
  },
  AddSpottingEntry: { addEvent: { id: String(NEW_EVENT_ID) } },
  // The line overview page's own reads.
  LineSpottingGrid: {
    lines: [
      { id: "1", vehicleSpottingTrends: [{ dateKey: dayKey(10), count: 1, vehicle: { id: "1" } }] },
    ],
  },
  LineSpottingBounds: { lines: [{ id: "1", vehicleSpottingTrends: [{ dateKey: yearKey }] }] },
};

/** A real, tiny JPEG made by the browser itself, so the test carries no fixture file. */
async function makeJpeg(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    canvas.getContext("2d")!.fillRect(0, 0, 8, 8);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg"));
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  });
  return Buffer.from(base64, "base64");
}

/** The text value of one multipart form field (the JPEG field is binary and is not read this way). */
function multipartField(body: Buffer, name: string): string | undefined {
  return new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`).exec(body.toString("latin1"))?.[1];
}

/** The bytes of the multipart part `name` (a file field), without its headers and boundary lines. */
function multipartFile(request: Request, name: string): Buffer | undefined {
  const body = request.postDataBuffer() ?? Buffer.alloc(0);
  const boundary = /boundary=(.+)$/.exec(request.headers()["content-type"] ?? "")?.[1];
  const header = body.indexOf(`name="${name}"`);
  if (!boundary || header < 0) {
    return undefined;
  }
  const start = body.indexOf("\r\n\r\n", header) + 4;
  return body.subarray(start, body.indexOf(`\r\n--${boundary}`, start));
}

/**
 * A landscape JPEG over 9 MB stored the way a phone stores a portrait photo: Exif Orientation 6, so
 * a viewer shows it turned 90 degrees clockwise. Noise makes it big; the solid red block at its
 * stored top-left corner tells which way it ends up: the top-right once it is turned upright.
 */
async function makeSidewaysJpeg(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ([width, height]) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      const noise = context.createImageData(width, height);
      for (let at = 0; at < noise.data.length; at += 65536) {
        crypto.getRandomValues(noise.data.subarray(at, at + 65536)); // at most 64 KB per call
      }
      for (let i = 3; i < noise.data.length; i += 4) {
        noise.data[i] = 255;
      }
      context.putImageData(noise, 0, 0);
      context.fillStyle = "#f00";
      context.fillRect(0, 0, width / 5, height / 5);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 1),
      );
      const jpeg = new Uint8Array(await blob!.arrayBuffer());
      // An Exif APP1 segment (34 bytes) whose only IFD0 entry is Orientation (0x0112) = 6, put after
      // the JFIF segment.
      const exif = [
        ...[0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0], // marker, length, "Exif\0\0"
        ...[0x49, 0x49, 0x2a, 0, 0x08, 0, 0, 0], // little-endian TIFF header, IFD0 at 8
        ...[0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0, 0, 0, 0x06, 0, 0, 0], // 1 entry: Orientation
        ...[0, 0, 0, 0], // no IFD1
      ];
      const afterJfif = 4 + ((jpeg[4] << 8) | jpeg[5]);
      const tagged = new Blob(
        [jpeg.subarray(0, afterJfif), new Uint8Array(exif), jpeg.subarray(afterJfif)],
        { type: "image/jpeg" },
      );
      return await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(",")[1]);
        reader.readAsDataURL(tagged);
      });
    },
    [2400, 1600],
  );
  return Buffer.from(base64, "base64");
}

interface UploadRequest {
  relatedId: string | undefined;
  uploadType: string | undefined;
  authKey: string | undefined;
  hasImage: boolean;
}

/** Opens the vehicle page's report sheet with the line, the vehicle and a note filled in. */
async function openReportForm(page: Page): Promise<void> {
  await page.goto("/spotting/1/vehicle/1");
  await expect(page.getByRole("heading", { name: "101", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add a Spotting Entry" }).first().click();

  await page.getByRole("combobox", { name: "Line", exact: true }).click();
  await page.getByRole("option", { name: /L1/ }).click();
  await page.getByRole("combobox", { name: "Vehicle", exact: true }).click();
  await page.getByRole("option", { name: /101/ }).click();
  await page.getByLabel("Notes (optional)").fill("Cab end, platform 2");
}

test("USER: reports a spotting with a photo from the vehicle page", async ({ page }) => {
  const token = await loginAs(page);
  await routeGraphQLToMock(page);
  const uploads: UploadRequest[] = [];
  await page.route("**/upload/", async (route) => {
    const request = route.request();
    const body = request.postDataBuffer() ?? Buffer.alloc(0);
    uploads.push({
      relatedId: multipartField(body, "related_id"),
      uploadType: multipartField(body, "upload_type"),
      authKey: request.headers()["firebase-auth-key"],
      hasImage: /name="image"; filename="spot\.jpg"/.test(body.toString("latin1")),
    });
    await route.fulfill({ json: {} });
  });
  await configureMock(STUBS);

  await openReportForm(page);
  await page.locator('app-photo-picker input[type="file"]').setInputFiles({
    name: "spot.jpg",
    mimeType: "image/jpeg",
    buffer: await makeJpeg(page),
  });
  await expect(page.locator("app-photo-picker img")).toHaveCount(1);

  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Spotting entry recorded!")).toBeVisible();

  const call = (await recordedCalls()).find((c) => c.operationName === "AddSpottingEntry");
  expect(call?.authKey).toBe(token);
  expect(call?.variables).toMatchObject({
    data: { vehicle: "1", notes: "Cab end, platform 2", type: "JUST_SPOTTING", isAnonymous: false },
  });

  // The queue sends every second; the photo is filed against the event the mutation returned.
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0]).toEqual({
    relatedId: String(NEW_EVENT_ID),
    uploadType: "SPOTTING_EVENT",
    authKey: token,
    hasImage: true,
  });
});

test("USER: a photo over 9 MB is compressed below 9 MB and uploaded upright, turned once", async ({
  page,
}) => {
  await loginAs(page);
  await routeGraphQLToMock(page);
  const uploaded: Buffer[] = [];
  await page.route("**/upload/", async (route) => {
    uploaded.push(multipartFile(route.request(), "image") ?? Buffer.alloc(0));
    await route.fulfill({ json: {} });
  });
  await configureMock(STUBS);

  await openReportForm(page);
  const original = await makeSidewaysJpeg(page);
  expect(original.length).toBeGreaterThan(9e6);
  await page.locator('app-photo-picker input[type="file"]').setInputFiles({
    name: "spot.jpg",
    mimeType: "image/jpeg",
    buffer: original,
  });
  await expect(page.locator("app-photo-picker img")).toHaveCount(1);

  // Submit waits while the photo is compressed (the real decoder and encoder, not a fake).
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Spotting entry recorded!")).toBeVisible();
  await expect.poll(() => uploaded.length).toBe(1);

  // The size limit leaves room for the Exif segment, which is at most 64 KB.
  expect(uploaded[0].length).toBeGreaterThan(0);
  expect(uploaded[0].length).toBeLessThanOrEqual(9e6 + 65_536);
  // What any viewer shows of the uploaded file: its Exif orientation applied, once.
  const shown = await page.evaluate(async (base64) => {
    const response = await fetch(`data:image/jpeg;base64,${base64}`);
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    /** The mean colour of the 40 x 40 pixels around a point given as fractions of the image. */
    const around = (x: number, y: number) => {
      const { data } = context.getImageData(bitmap.width * x - 20, bitmap.height * y - 20, 40, 40);
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        sum[0] += data[i];
        sum[1] += data[i + 1];
        sum[2] += data[i + 2];
      }
      return sum.map((channel) => Math.round(channel / (data.length / 4)));
    };
    return {
      width: bitmap.width,
      height: bitmap.height,
      topLeft: around(0.1, 0.1),
      topRight: around(0.9, 0.1),
      bottomLeft: around(0.1, 0.9),
      bottomRight: around(0.9, 0.9),
    };
  }, uploaded[0].toString("base64"));

  const isRed = ([red, green, blue]: number[]) => red > 200 && green < 60 && blue < 60;
  // Stored 2400 x 1600 with Orientation 6, shown 1600 x 2400: landscape would mean it was never
  // turned, or turned twice.
  expect(shown.width).toBeLessThan(shown.height);
  expect(isRed(shown.topRight)).toBe(true);
  expect([shown.topLeft, shown.bottomLeft, shown.bottomRight].map(isRed)).toEqual([
    false,
    false,
    false,
  ]);
});

test("VISITOR: the spotting pages have no automatically detectable accessibility violations", async ({
  page,
}) => {
  await routeGraphQLToMock(page);
  await configureMock(STUBS);

  for (const [path, loaded] of [
    ["/spotting/1", page.locator('a[href="/spotting/1/vehicle/1"]:visible').first()],
    ["/spotting/1/vehicle/1", page.getByRole("heading", { name: "101", exact: true }).first()],
  ] as const) {
    await page.goto(path);
    await expect(loaded).toBeVisible();

    // Known app defects, reported rather than fixed here: the nav wordmark outside any landmark and
    // the line overview's heading levels; on a phone also the nav logo link, which has no text
    // once the wordmark is hidden, and a line overview without a level-one heading.
    const onPhone = test.info().project.name === "mobile";
    await expectNoNewAxeViolations(page, path, [
      "region",
      "heading-order",
      ...(onPhone ? ["link-name", "page-has-heading-one"] : []),
    ]);
  }
});
