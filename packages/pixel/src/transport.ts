// Delivery to the shop's own collector. The body is text/plain so the request is a CORS "simple" request (no preflight), and the shop's access
// token travels in the body because a beacon cannot set headers. Visible page: fetch with keepalive (the status tells us whether to retry).
// Page going away: sendBeacon, which the browser finishes after the page is gone.
export type SendResult = "ok" | "retry" | "drop";
export type Transport = (url: string, body: string, opts: { unloading: boolean }) => Promise<SendResult>;

/** sendBeacon and keepalive fetch both cap a request near 64 KB. */
export const MAX_REQUEST_BYTES = 60 * 1024;

/** 4xx other than a timeout or rate limit will not improve on a retry. */
const classify = (status: number): SendResult => (status >= 200 && status < 300 ? "ok" : status === 408 || status === 429 || status >= 500 ? "retry" : "drop");

export const browserTransport: Transport = async (url, body, { unloading }) => {
  const nav = globalThis.navigator;
  if (unloading && nav?.sendBeacon) {
    try { if (nav.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return "ok"; } catch { /* fall through to fetch */ }
  }
  try {
    const res = await fetch(url, { method: "POST", body, keepalive: body.length < MAX_REQUEST_BYTES, headers: { "content-type": "text/plain;charset=UTF-8" }, credentials: "same-origin" });
    return classify(res.status);
  } catch { return "retry"; }
};
