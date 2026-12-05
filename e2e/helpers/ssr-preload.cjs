// Preload for the SSR server under test (e2e/station-ssr.spec.ts). The development bundle's backend is
// http://localhost:8000/, so connections there go to the mock; nothing else may leave the machine
// (the server calls Sentry.init with a real DSN).
"use strict";
const net = require("node:net");

const real = net.Socket.prototype.connect;
const LOOPBACK = /^(localhost|127\.|::1$|::$|0\.0\.0\.0$)/;

net.Socket.prototype.connect = function connect(...args) {
  const first = args[0];
  const options = Array.isArray(first) ? first[0] : first;
  if (typeof options === "object" && options !== null && !options.path) {
    const host = options.host ?? "localhost";
    if (!LOOPBACK.test(host)) return refuse(this, host);
    if (Number(options.port) === 8000) options.port = Number(process.env["SSR_MOCK_PORT"]);
  } else if (typeof first === "number") {
    const host = typeof args[1] === "string" ? args[1] : "localhost";
    if (!LOOPBACK.test(host)) return refuse(this, host);
    if (first === 8000) args[0] = Number(process.env["SSR_MOCK_PORT"]);
  }
  return real.apply(this, args);
};

function refuse(socket, host) {
  process.stderr.write(`ssr-preload: non-local connection refused: ${host}\n`);
  process.nextTick(() => socket.destroy(new Error(`ssr-preload: refused ${host}`)));
  return socket;
}
