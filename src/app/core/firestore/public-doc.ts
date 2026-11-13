import { HttpContext, HttpErrorResponse, httpResource } from "@angular/common/http";
import { RESPONSE_INIT, computed, effect, inject } from "@angular/core";

import { environment } from "../../../environments/environment";
import { injectIsBrowser } from "../composables/is-browser";
import { ANONYMOUS } from "../http/auth.interceptor";

/** One field value in the Firestore REST API's typed JSON (`{ "stringValue": "…" }` and so on). */
export type FirestoreValue = {
  mapValue?: { fields?: Record<string, FirestoreValue> };
  arrayValue?: { values?: FirestoreValue[] };
  integerValue?: string;
} & Record<string, unknown>;

/** A document's `fields` as plain JSON, the shape the Firestore SDK's `snap.data()` returns. */
export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> = {},
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]),
  );
}

export function decodeFirestoreValue(value: FirestoreValue): unknown {
  if (value.mapValue) {
    return decodeFirestoreFields(value.mapValue.fields);
  }
  if (value.arrayValue) {
    return (value.arrayValue.values ?? []).map(decodeFirestoreValue);
  }
  // int64 travels as a string; the SDK hands it out as a number too.
  if (value.integerValue !== undefined) {
    return Number(value.integerValue);
  }
  // Every other type (string, boolean, double, timestamp, null, reference, bytes, geo point)
  // carries its value as is.
  return Object.values(value)[0];
}

const DOCUMENTS_URL = `https://firestore.googleapis.com/v1/projects/${environment.firebase.projectId}/databases/(default)/documents`;

/** The server gives up on a stalled read fast, so it cannot hold the render. */
const SERVER_TIMEOUT_MS = 5_000;
/** The browser waits for a slow link, but still ends in the error state with its Retry button. */
const BROWSER_TIMEOUT_MS = 20_000;

/**
 * One read of the public CMS document `public/<name>` over the Firestore REST API, so a page needs
 * no Firestore SDK. It is an `httpResource` GET: the server renders the document and the SSR
 * transfer cache hands the answer to the browser. The deployed Firestore rules (the repo holds no
 * rules file) let anyone read `public/**`: `match /public/{document=**} { allow read; … }`. So the
 * request carries no token and no API key (a key restricted to the site's referrers would fail on
 * the server, which sends none).
 *
 * On the server a failed read (anything but a missing document) also makes the response a 503, so
 * an edge cache that stores only 200s never keeps the error page and a crawler retries later. The
 * browser reads again on its own, as errors are not part of the transfer cache.
 */
export function publicDocResource<T>(name: string) {
  const timeout = injectIsBrowser() ? BROWSER_TIMEOUT_MS : SERVER_TIMEOUT_MS;
  const responseInit = inject(RESPONSE_INIT);
  const resource = httpResource(
    () => ({
      url: `${DOCUMENTS_URL}/public/${name}`,
      timeout,
      context: new HttpContext().set(ANONYMOUS, true),
    }),
    {
      parse: (raw) =>
        decodeFirestoreFields((raw as { fields?: Record<string, FirestoreValue> }).fields) as T,
    },
  );
  const isError = computed(() => {
    // A retry clears the error at once and shows the loading state until it answers.
    const error = resource.isLoading() ? undefined : resource.error();
    return error !== undefined && !(error instanceof HttpErrorResponse && error.status === 404);
  });
  if (responseInit) {
    effect(() => {
      if (isError()) {
        responseInit.status = 503;
      }
    });
  }
  return {
    /** The document, or `undefined` while the first read runs, after an error, or when it does
     * not exist. */
    data: computed(() => (resource.hasValue() ? resource.value() : undefined)),
    /** The first read, and a retry after an error. Nothing reloads a document that is shown. */
    isLoading: computed(() => resource.isLoading() && !resource.hasValue()),
    /** A failed read, until a retry starts. A missing document answers 404 and reads as
     * `undefined`, not as an error. */
    isError,
    retry: () => resource.reload(),
    /** Shows a document this page has just written, without reading it back. */
    set: (doc: T) => resource.value.set(doc),
  };
}
