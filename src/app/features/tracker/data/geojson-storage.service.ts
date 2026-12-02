import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { getApps, initializeApp } from "firebase/app";
import { getStorage, getDownloadURL, ref } from "firebase/storage";
import type { FeatureCollection } from "geojson";
import { environment } from "../../../../environments/environment";

function firebaseApp() {
  return getApps().length ? getApps()[0] : initializeApp(environment.firebase);
}

/**
 * Fetches a zipped GeoJSON file from Firebase Cloud Storage. Ported from GetGeojsonService —
 * used for the always-on rail-line overlay (`gs://.../malaysia_railway.geo.zip`). `jszip` is a
 * chunk of its own, loaded with `import()` while the archive downloads, so it is not part of the
 * tracker's page chunk.
 */
@Injectable({ providedIn: "root" })
export class GeojsonStorageService {
  private readonly http = inject(HttpClient);

  async getData(gsUrl: string, filePathInZip: string): Promise<FeatureCollection> {
    const [buffer, jszip] = await Promise.all([this.download(gsUrl), import("jszip")]);
    const zip = await jszip.default.loadAsync(buffer);
    const file = zip.file(filePathInZip);
    if (!file) {
      throw new Error(`${filePathInZip} not found in ${gsUrl}`);
    }
    const text = await file.async("string");
    return JSON.parse(text);
  }

  private async download(gsUrl: string): Promise<ArrayBuffer> {
    const storage = getStorage(firebaseApp());
    const downloadUrl = await getDownloadURL(ref(storage, gsUrl));
    return firstValueFrom(this.http.get(downloadUrl, { responseType: "arraybuffer" }));
  }
}
