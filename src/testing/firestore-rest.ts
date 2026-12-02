import type { HttpTestingController } from "@angular/common/http/testing";

import type { FirestoreValue } from "../app/core/firestore/public-doc";

/** A plain value in the Firestore REST API's typed JSON, the inverse of `decodeFirestoreValue`. */
function encode(value: unknown): FirestoreValue {
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encode) } };
  }
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === "object") {
    return { mapValue: { fields: encodeFields(value) } };
  }
  if (typeof value === "boolean") {
    return { booleanValue: value };
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  return { stringValue: String(value) };
}

function encodeFields(value: object): Record<string, FirestoreValue> {
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, encode(field)]));
}

/** The body the REST API answers a read of `public/<name>` with: the document's typed fields. */
export function restDocument(name: string, doc: object) {
  return {
    name: `projects/test/databases/(default)/documents/public/${name}`,
    fields: encodeFields(doc),
  };
}

/**
 * Answers the pending `publicDocResource` read of `public/<name>` the way the REST API does: the
 * document's fields, a 404 for `undefined` (no such document), or the given error status.
 */
export function flushPublicDoc(
  httpMock: HttpTestingController,
  name: string,
  doc: object | undefined,
  errorStatus?: number,
): void {
  const request = httpMock.expectOne((req) => req.url.endsWith(`/documents/public/${name}`));
  if (errorStatus !== undefined) {
    request.flush("error", { status: errorStatus, statusText: "Error" });
  } else if (doc === undefined) {
    request.flush(
      { error: { code: 404, status: "NOT_FOUND" } },
      { status: 404, statusText: "Not Found" },
    );
  } else {
    request.flush(restDocument(name, doc));
  }
}
