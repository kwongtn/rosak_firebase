/**
 * HTTP-level checks of the exported `api` function: routing, auth rejection, request parsing, and
 * the deploy manifest. Firebase and Gemini are mocked; nothing leaves the machine.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as exported from "./index";

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  collection: vi.fn(),
  count: vi.fn(),
  generateContent: vi.fn(),
  getGenerativeModel: vi.fn(),
  fetchPage: vi.fn(),
}));

vi.mock("firebase-admin/app", () => ({ initializeApp: vi.fn() }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: mocks.verifyIdToken }),
}));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { increment: (by: number) => ({ by }) },
  getFirestore: () => ({
    collection: (name: string) => {
      mocks.collection(name);
      return {
        doc: () => ({
          get: async () => ({ exists: true, data: () => ({ count: mocks.count() }) }),
          set: async () => undefined,
        }),
      };
    },
  }),
}));
vi.mock("@google/generative-ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/generative-ai")>()),
  GoogleGenerativeAI: class {
    getGenerativeModel(config: unknown) {
      mocks.getGenerativeModel(config);
      return { generateContent: mocks.generateContent };
    }
  },
}));
vi.mock("./utils/pageContentFetcher", () => ({
  getPageContentFetcher: () => ({ fetch: mocks.fetchPage }),
}));

type ApiArgs = Parameters<typeof exported.api>;

function callApi(req: IncomingMessage, res: ServerResponse): void {
  void exported.api(req as unknown as ApiArgs[0], res as unknown as ApiArgs[1]);
}

/** `direct` hands the raw stream to the app. `preParsed` consumes it first and sets `body`, which
 * is what the Functions Framework does in production (`_body` is body-parser 1's marker for it). */
const direct = createServer(callApi);
const preParsed = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString();
    Object.assign(req, { body: text ? JSON.parse(text) : {}, _body: true });
    callApi(req, res);
  });
});

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

async function call(
  path: string,
  init: { method?: string; token?: string | null; headers?: object; body?: string } = {},
  server: Server = direct,
): Promise<{ status: number; headers: Headers; json: unknown }> {
  const { method = "POST", token = "good-token", headers, body } = init;
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { ...(token === null ? {} : { Authorization: `Bearer ${token}` }), ...headers },
    body,
  });
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.startsWith("application/json");
  return {
    status: response.status,
    headers: response.headers,
    json: isJson ? JSON.parse(text) : text,
  };
}

function post(path: string, body: unknown, server?: Server) {
  return call(
    path,
    { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    server,
  );
}

const ROUTES = [
  "/staging/v1/extract",
  "/main/v1/extract",
  "/prod/v1/extract",
  "/staging/v1/summarize",
  "/main/v1/summarize",
  "/prod/v1/summarize",
];

const SUMMARY = { title: "t", brief: "b", details: "d" };

beforeAll(async () => {
  await Promise.all([listen(direct), listen(preParsed)]);
});

afterAll(() => {
  direct.close();
  preParsed.close();
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("GEMINI_API_KEY", "fake-key");
  mocks.verifyIdToken.mockResolvedValue({ uid: "u1" });
  mocks.count.mockReturnValue(0);
  mocks.fetchPage.mockResolvedValue("page text");
  mocks.generateContent.mockResolvedValue({ response: { text: () => JSON.stringify(SUMMARY) } });
});

describe("routing", () => {
  it.each(ROUTES)("matches POST %s", async (path) => {
    const response = await call(path, { token: null });

    expect(response.status).toBe(401);
  });

  it.each(["/staging/v1/extract/", "/Staging/V1/Extract", "/staging/v1/extract?x=1"])(
    "also matches %s",
    async (path) => {
      expect((await call(path, { token: null })).status).toBe(401);
    },
  );

  it.each(["/", "/v1/extract", "/dev/v1/extract", "/api/staging/v1/extract"])(
    "answers 404 for POST %s",
    async (path) => {
      const response = await call(path);

      expect(response.status).toBe(404);
      expect(response.json).toEqual({ error: "not-found", message: "Unknown endpoint" });
    },
  );

  it("answers 404 for GET on a POST route", async () => {
    expect((await call("/main/v1/extract", { method: "GET" })).status).toBe(404);
  });

  it("answers a CORS preflight with the caller's origin", async () => {
    const response = await call("/main/v1/extract", {
      method: "OPTIONS",
      token: null,
      headers: { Origin: "https://app.example", "Access-Control-Request-Method": "POST" },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://app.example");
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it.each([
    ["/staging/v1/summarize", "rate_limits_staging"],
    ["/main/v1/summarize", "rate_limits"],
    ["/prod/v1/summarize", "rate_limits"],
  ])("rate limits %s in %s", async (path, collection) => {
    await post(path, { chronologies: [] });

    expect(mocks.collection).toHaveBeenCalledWith(collection);
  });
});

describe("auth", () => {
  it.each([undefined, "Basic abc", "Bearer ", "Bearertoken"])(
    "rejects the Authorization header %j without verifying anything",
    async (authorization) => {
      const response = await call("/main/v1/extract", {
        token: null,
        headers: authorization === undefined ? {} : { Authorization: authorization },
      });

      expect(response.status).toBe(401);
      expect(response.json).toEqual({
        error: "AuthError",
        message: "Missing or malformed Authorization header",
      });
      expect(mocks.verifyIdToken).not.toHaveBeenCalled();
      expect(mocks.collection).not.toHaveBeenCalled();
    },
  );

  it("rejects a token that fails verification, before spending quota or Gemini calls", async () => {
    mocks.verifyIdToken.mockRejectedValue(new Error("expired"));

    const response = await post("/main/v1/summarize", {});

    expect(response.status).toBe(401);
    expect(response.json).toEqual({ error: "AuthError", message: "Invalid or expired token" });
    expect(mocks.collection).not.toHaveBeenCalled();
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });

  it("passes the token to verification unchanged and accepts a lower-case scheme", async () => {
    await call("/main/v1/summarize", {
      token: null,
      headers: { Authorization: "bearer abc.def.ghi" },
    });

    expect(mocks.verifyIdToken).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("answers 429 once the hourly quota is used", async () => {
    mocks.count.mockReturnValue(20);

    const response = await post("/main/v1/summarize", {});

    expect(response.status).toBe(429);
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });
});

describe("request parsing", () => {
  it.each(['{"url":', '"just a string"'])("answers 400 invalid-json for %s", async (body) => {
    const response = await call("/main/v1/extract", {
      headers: { "Content-Type": "application/json" },
      body,
    });

    expect(response.status).toBe(400);
    expect(response.json).toEqual({
      error: "invalid-json",
      message: "Request body must be valid JSON",
    });
  });

  it("rejects an array body", async () => {
    const response = await post("/main/v1/summarize", []);

    expect(response.status).toBe(400);
    expect(response.json).toEqual({
      error: "ValidationError",
      message: "Request body must be a JSON object",
    });
  });

  it("answers 413 for a body over the parser limit", async () => {
    const response = await post("/main/v1/summarize", { padding: "x".repeat(200_000) });

    expect(response.status).toBe(413);
  });

  it.each([{}, { headers: { "Content-Type": "text/plain" }, body: '{"url":"x"}' }])(
    "treats a missing or non-JSON body as an empty object (%j)",
    async (init) => {
      const extract = await call("/main/v1/extract", init);
      const summarize = await call("/main/v1/summarize", init);

      expect(extract.status).toBe(400);
      expect(extract.json).toEqual({
        error: "ValidationError",
        message: "url and requestId required",
      });
      expect(summarize.status).toBe(200);
    },
  );

  it.each([
    [{ requestId: "r" }, "url and requestId required"],
    [{ url: "not a url", requestId: "r" }, "url must be an absolute http(s) URL"],
    [{ url: "file:///etc/passwd", requestId: "r" }, "url must use http or https"],
  ])("validates the extract body %j", async (body, message) => {
    const response = await post("/main/v1/extract", body);

    expect(response.status).toBe(400);
    expect(response.json).toEqual({ error: "ValidationError", message });
    expect(mocks.fetchPage).not.toHaveBeenCalled();
  });

  it("answers 503 without a Gemini key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");

    expect((await post("/main/v1/summarize", {})).status).toBe(503);
  });

  describe.each([
    ["raw stream", direct],
    ["body already parsed by the platform", preParsed],
  ])("%s", (_name, server) => {
    it("summarizes the posted chronologies", async () => {
      const response = await post(
        "/main/v1/summarize",
        { chronologies: [{ datetime: "10:00", content: "Train stopped" }] },
        server,
      );

      expect(response.status).toBe(200);
      expect(response.json).toEqual(SUMMARY);
      expect(mocks.generateContent.mock.calls[0]?.[0]).toContain("[10:00] Train stopped");
      expect(mocks.getGenerativeModel).toHaveBeenCalledWith(
        expect.objectContaining({ model: "gemini-2.5-flash" }),
      );
    });

    it("extracts from the posted URL and echoes the requestId", async () => {
      const response = await post(
        "/staging/v1/extract",
        { url: "https://example.com/a", requestId: "r1" },
        server,
      );

      expect(response.status).toBe(200);
      expect(response.json).toMatchObject({ requestId: "r1", data: { title: "t" } });
      expect(mocks.fetchPage).toHaveBeenCalledWith("https://example.com/a");
    });
  });

  it("answers a generic 500 when Gemini fails", async () => {
    mocks.generateContent.mockRejectedValue(new Error("secret upstream detail"));

    const response = await post("/main/v1/summarize", {});

    expect(response.status).toBe(500);
    expect(response.json).toEqual({ error: "internal", message: "Request failed" });
  });
});

describe("legacy callables", () => {
  const context = (uid?: string) =>
    (uid ? { auth: { uid } } : {}) as Parameters<typeof exported.extractIncidentData.run>[1];

  it.each(["extractIncidentData", "summarizeIncident"] as const)(
    "%s rejects a signed-out caller",
    async (name) => {
      await expect(exported[name].run({}, context())).rejects.toMatchObject({
        code: "unauthenticated",
      });
    },
  );

  it("maps a validation failure to invalid-argument", async () => {
    await expect(exported.extractIncidentData.run({}, context("u1"))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });
});

describe("deploy manifest", () => {
  const common = { platform: "gcfv1", region: ["asia-southeast1"], availableMemoryMb: 256 };

  it("exports exactly the three 1st gen functions with their options", () => {
    const endpoints = Object.fromEntries(
      Object.entries(exported).map(([name, fn]) => [
        name,
        (fn as unknown as { __endpoint: unknown }).__endpoint,
      ]),
    );

    expect(Object.keys(endpoints).sort()).toEqual([
      "api",
      "extractIncidentData",
      "summarizeIncident",
    ]);
    expect(endpoints["api"]).toMatchObject({
      ...common,
      timeoutSeconds: 30,
      httpsTrigger: {},
      secretEnvironmentVariables: [{ key: "GEMINI_API_KEY" }],
    });
    expect(endpoints["extractIncidentData"]).toMatchObject({
      ...common,
      timeoutSeconds: 20,
      callableTrigger: {},
    });
    expect(endpoints["summarizeIncident"]).toMatchObject({
      ...common,
      timeoutSeconds: 30,
      callableTrigger: {},
    });
  });
});
