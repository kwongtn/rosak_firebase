import { Environment } from "./environment.model";
import { firebaseConfig } from "./firebase-config.generated";
import { runtimeConfig } from "./runtime-config.generated";

export const environment: Environment = {
  production: false,
  environmentName: "development",
  backendUrl: "http://localhost:8000/",
  backendGraphqlUrl: "http://localhost:8000/graphql/",
  firebase: firebaseConfig,
  upload: {
    concurrency: 10,
  },
  captcha: {
    siteKey: "6LdKj0QhAAAAAOEKyuxa6X2kIhVhgfinAorgxc4r",
  },
  mapbox: {
    token:
      "pk.eyJ1Ijoia3dvbmd0biIsImEiOiJjbHd3d241ZWExMGhyMmpzN3hzcTh1bXU5In0.eQt0fqq-1aRq023MLG7VPg",
  },
  // Empty unless FCM_VAPID_KEY is set for `npm start`, so local alerts stay off by default.
  fcm: {
    vapidKey: runtimeConfig.fcmVapidKey,
  },
  assetFaults: {
    contactAddress: runtimeConfig.assetContactAddress,
  },
  // Off in development builds (browser and server render): nothing from a developer's machine, a
  // test or CI may reach the Sentry project. Production and staging build from environment.ts.
  sentry: {
    dsn: undefined,
    tunnel: undefined,
  },
};
