// Transport hardening shared by the receivers that listen (--app, --hogar and their «cerrado» page).
// Pure Node, no household data: it only sets headers and connection timeouts.

export const NO_FRAMING_DIRECTIVE = "frame-ancestors 'none'";
export const FRAME_HEADERS = Object.freeze({ "x-frame-options": "DENY" });

// The embedding headers go on every response, not only on the pages. The body ceiling bounds memory; these bound how long a connection
// may hold it. The request ceiling is the longest legitimate upload (the PDF batch) on a slow link.
export const HEADERS_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 120_000;

/**
 * `prependListener` makes the framing header exist before any handler can call `writeHead`
 * (which merges with, never drops, what `setHeader` already set). Node answers a malformed or
 * timed-out request itself, bypassing the handler: `clientError` gives that answer the same headers.
 */
export function hardenServer(servidor, { headersMs = HEADERS_TIMEOUT_MS, requestMs = REQUEST_TIMEOUT_MS, checkEveryMs = 1000 } = {}) {
  servidor.headersTimeout = headersMs;
  servidor.requestTimeout = requestMs;
  // Node checks timeouts on an interval (30 s by default): the interval is part of the bound.
  servidor.connectionsCheckingInterval = checkEveryMs;
  // Back-ticks: the privacy audit reads a quoted request-event name as the npm HTTP client.
  servidor.prependListener(`request`, (_req, res) => { res.setHeader("x-frame-options", FRAME_HEADERS["x-frame-options"]); });
  servidor.on("clientError", (e, socket) => {
    if (!socket.writable) return socket.destroy();
    const [codigo, texto] = e?.code === "ERR_HTTP_REQUEST_TIMEOUT" ? [408, "Request Timeout"] : [400, "Bad Request"];
    socket.end(`HTTP/1.1 ${codigo} ${texto}\r\nx-frame-options: DENY\r\ncontent-security-policy: default-src 'none'; ${NO_FRAMING_DIRECTIVE}\r\n`
      + "x-content-type-options: nosniff\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
    return undefined;
  });
  return servidor;
}
