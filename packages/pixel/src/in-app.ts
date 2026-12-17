// Opt-in Triggered Ephemeral In-App evaluator & Persistent Bell Notification Feed client (`@archwayai/pixel/in-app`).
// Kept out of the core <6 KB gzip bundle so storefronts only pay for it when enabling popups, forms, or the Bell inbox.
import type { ConsentSource } from "./consent.ts";
import { observeManualConsentChanges } from "./consent-observers.ts";
import type { Pixel } from "./pixel.ts";
import { localPath } from "./provenance.ts";
import type { ArchwayEvent } from "./spec/types.ts";

export interface InAppTriggerRule {
  readonly eventName: string;
  readonly urlGlob?: string;
  readonly delaySec?: number;
}

export interface EligibleInAppCampaign {
  readonly campaignId: string;
  readonly name: string;
  readonly priority: number;
  readonly triggerRule: InAppTriggerRule;
  readonly elements: readonly Record<string, unknown>[];
  readonly minTriggerIntervalSec: number;
  readonly maxImpressions: number;
}

export interface InAppEvaluatorConfig {
  readonly pixel: Pixel;
  readonly endpoint: string;
  readonly customerToken?: string;
  readonly consentSource?: ConsentSource;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly onDisplay: (campaign: EligibleInAppCampaign) => void;
}

export interface InAppEvaluator {
  refresh(): Promise<readonly EligibleInAppCampaign[]>;
  getEligible(): readonly EligibleInAppCampaign[];
  recordImpression(campaignId: string): void;
  recordClick(campaignId: string, url?: string): void;
  recordDismiss(campaignId: string, reason?: string): void;
  destroy(): void;
}

type CompiledGlob = null | { readonly prefix: string; readonly suffix: string; readonly mid: readonly string[]; readonly exact: boolean };

function compileUrlGlob(glob?: string): CompiledGlob {
  if (!glob || glob === "*") return null;
  const parts = glob.split("*");
  if (parts.length === 1) return { prefix: glob, suffix: "", mid: [], exact: true };
  const prefix = parts[0]!;
  const suffix = parts[parts.length - 1]!;
  const mid: string[] = [];
  for (let i = 1; i < parts.length - 1; i++) {
    if (parts[i]!.length > 0) mid.push(parts[i]!);
  }
  return { prefix, suffix, mid, exact: false };
}

function matchesCompiledGlob(path: string, g: CompiledGlob): boolean {
  if (g === null) return true;
  if (g.exact) return path === g.prefix;
  const { prefix, suffix, mid } = g;
  if (path.length < prefix.length + suffix.length) return false;
  if (prefix && !path.startsWith(prefix)) return false;
  if (suffix && !path.endsWith(suffix)) return false;
  let pos = prefix.length;
  const end = path.length - suffix.length;
  for (let i = 0; i < mid.length; i++) {
    const seg = mid[i]!;
    const idx = path.indexOf(seg, pos);
    if (idx === -1 || idx + seg.length > end) return false;
    pos = idx + seg.length;
  }
  return true;
}

type CompiledCampaign = { readonly campaign: EligibleInAppCampaign; readonly glob: CompiledGlob };

/**
 * Local zero-latency Triggered Ephemeral In-App evaluator:
 * prefetches eligible campaign rulesets once at session start, evaluates triggers locally on the pixel stream
 * with priority, cooldown, frequency cap, and CMP gate, and emits canonical `message_*` events.
 */
export function createInAppEvaluator(config: InAppEvaluatorConfig): InAppEvaluator {
  const fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const now = config.now ?? Date.now;
  let eligible: EligibleInAppCampaign[] = [];
  let eligibleByEvent = new Map<string, CompiledCampaign[]>();
  let eligibleById = new Map<string, EligibleInAppCampaign>();
  const impressions = new Map<string, { count: number; lastMs: number }>();

  const setEligible = (next: EligibleInAppCampaign[]) => {
    eligible = next;
    eligibleByEvent = new Map();
    eligibleById = new Map();
    for (let i = 0; i < next.length; i++) {
      const c = next[i]!;
      if (!eligibleById.has(c.campaignId)) eligibleById.set(c.campaignId, c);
      const evName = c.triggerRule.eventName;
      let bucket = eligibleByEvent.get(evName);
      if (!bucket) { bucket = []; eligibleByEvent.set(evName, bucket); }
      bucket.push({ campaign: c, glob: compileUrlGlob(c.triggerRule.urlGlob) });
    }
  };
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  let destroyed = false;
  let pendingRefresh = false;
  let hadRefreshRequest = false;
  let refreshInFlight = 0;
  let refreshSeq = 0;

  const hasAnalyticsConsent = (): boolean => config.pixel.consent.decided && config.pixel.consent.categories.analytics;
  let wasAnalyticsOpen = hasAnalyticsConsent();

  const cancelPending = () => {
    for (const timer of [...pendingTimers]) {
      clearTimeout(timer);
      pendingTimers.delete(timer);
    }
  };

  const handleAnalyticsClosed = () => {
    const hadState = wasAnalyticsOpen || eligible.length > 0 || refreshInFlight > 0 || pendingTimers.size > 0;
    wasAnalyticsOpen = false;
    cancelPending();
    if (hadState) refreshSeq += 1;
    if (eligible.length > 0 || refreshInFlight > 0 || hadRefreshRequest) {
      pendingRefresh = true;
    }
    setEligible([]);
  };

  const syncConsent = () => {
    if (destroyed) return;
    if (!hasAnalyticsConsent()) {
      handleAnalyticsClosed();
      return;
    }
    wasAnalyticsOpen = true;
    if (pendingRefresh) void refresh().catch(() => undefined);
  };

  const canShow = (c: EligibleInAppCampaign, nowMs: number): boolean => {
    const rec = impressions.get(c.campaignId);
    if (Number.isNaN(c.maxImpressions) || (rec?.count ?? 0) >= c.maxImpressions) return false;
    if (!rec) return true;
    return nowMs - rec.lastMs >= c.minTriggerIntervalSec * 1000;
  };

  const showCampaign = (campaignId: string, nowMs: number) => {
    if (destroyed || !hasAnalyticsConsent()) {
      if (!destroyed) handleAnalyticsClosed();
      return;
    }
    const current = eligibleById.get(campaignId);
    if (!current || !canShow(current, nowMs)) return;
    const prev = impressions.get(current.campaignId);
    impressions.set(current.campaignId, { count: (prev?.count ?? 0) + 1, lastMs: nowMs });
    config.onDisplay(current);
  };

  async function refresh(): Promise<readonly EligibleInAppCampaign[]> {
    if (destroyed) return [];
    hadRefreshRequest = true;
    if (!hasAnalyticsConsent()) {
      handleAnalyticsClosed();
      return eligible;
    }
    pendingRefresh = false;
    const seq = ++refreshSeq;
    refreshInFlight += 1;
    try {
      const headers: Record<string, string> = { accept: "application/json" };
      if (config.customerToken) headers.authorization = `Bearer ${config.customerToken}`;
      else headers["x-archway-cid"] = config.pixel.clientId;
      const res = await fetchFn(config.endpoint, { method: "GET", headers });
      if (destroyed) return [];
      if (!hasAnalyticsConsent()) {
        handleAnalyticsClosed();
        return eligible;
      }
      if (seq !== refreshSeq) return eligible;
      if (!res.ok) return eligible;
      const body = (await res.json()) as { campaigns?: EligibleInAppCampaign[] };
      if (destroyed) return [];
      if (!hasAnalyticsConsent()) {
        handleAnalyticsClosed();
        return eligible;
      }
      if (seq !== refreshSeq) return eligible;
      setEligible([...(body.campaigns ?? [])].sort((a, b) => a.priority - b.priority));
      return eligible;
    } catch (error) {
      if (!destroyed && !hasAnalyticsConsent()) {
        handleAnalyticsClosed();
        return eligible;
      }
      throw error;
    } finally {
      refreshInFlight -= 1;
    }
  }

  const onEvent = (event: ArchwayEvent) => {
    if (destroyed || !hasAnalyticsConsent()) {
      if (!destroyed) handleAnalyticsClosed();
      return;
    }
    const candidates = eligibleByEvent.get(event.event_name);
    if (!candidates) return;
    const nowMs = now();
    const path = localPath(event) ?? event.context.page_path; // the real path, read here and never sent: the event carries a cut one on account, order and checkout pages
    let match: EligibleInAppCampaign | undefined;
    for (let i = 0; i < candidates.length; i++) {
      const entry = candidates[i]!;
      if (matchesCompiledGlob(path, entry.glob) && canShow(entry.campaign, nowMs)) {
        match = entry.campaign;
        break;
      }
    }
    if (!match) return;
    const delaySec = match.triggerRule.delaySec;
    if (typeof delaySec === "number" && Number.isFinite(delaySec) && delaySec > 0) {
      const campaignId = match.campaignId;
      const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        showCampaign(campaignId, now());
      }, delaySec * 1000);
      pendingTimers.add(timer);
      return;
    }
    showCampaign(match.campaignId, nowMs);
  };

  // Subscribes through Pixel's CMP-gated channel (waits for analytics consent; drops on decline).
  const unsubscribe = config.pixel.subscribe("all_events", onEvent);
  // Observe consent transitions directly (manualConsent updates, optional custom consentSource,
  // browser CMP DOM events, and Pixel's consent_changed stream) so analytics withdrawal always
  // closes the gate immediately—even without an explicit consentSource argument.
  const unsubscribeManualConsent = observeManualConsentChanges(syncConsent);
  const unsubscribeConsent = config.pixel.subscribe(
    "consent_changed",
    () => {
      syncConsent();
    },
    { consentExempt: true },
  );
  const unsubscribeExempt = config.pixel.subscribe(
    "all_events",
    () => {
      if (!destroyed && !hasAnalyticsConsent()) handleAnalyticsClosed();
    },
    { consentExempt: true },
  );
  const unsubscribeSource = config.consentSource?.subscribe(() => {
    syncConsent();
  });

  const onDocConsent = () => {
    syncConsent();
  };
  const doc = typeof document !== "undefined" ? document : undefined;
  doc?.addEventListener("visitorConsentCollected", onDocConsent);
  doc?.addEventListener("archway:consent", onDocConsent);

  return {
    refresh,
    getEligible: () => eligible,
    recordImpression(campaignId: string) {
      config.pixel.track("message_impression", { channel: "in_app", campaign_id: campaignId });
    },
    recordClick(campaignId: string, url?: string) {
      config.pixel.track("message_clicked", { channel: "in_app", campaign_id: campaignId, ...(url ? { url } : {}) });
    },
    recordDismiss(campaignId: string, reason?: string) {
      config.pixel.track("message_dismissed", { channel: "in_app", campaign_id: campaignId, ...(reason ? { reason } : {}) });
    },
    destroy() {
      destroyed = true;
      pendingRefresh = false;
      hadRefreshRequest = false;
      refreshSeq += 1;
      cancelPending();
      unsubscribe();
      unsubscribeManualConsent();
      unsubscribeConsent();
      unsubscribeExempt();
      unsubscribeSource?.();
      doc?.removeEventListener("visitorConsentCollected", onDocConsent);
      doc?.removeEventListener("archway:consent", onDocConsent);
      setEligible([]);
    },
  };
}

export interface InboxMessage {
  readonly messageId: string;
  readonly feedId: string;
  readonly sourceModule: string;
  readonly payload: Record<string, unknown>;
  readonly actionUrl: string | null;
  readonly priority: number;
  readonly seenAt: string | null;
  readonly readAt: string | null;
  readonly interactedAt: string | null;
  readonly archivedAt: string | null;
  readonly createdAt: string;
}

export interface InboxSnapshot {
  readonly items: readonly InboxMessage[];
  readonly metadata: { readonly total_count: number; readonly unread_count: number; readonly unseen_count: number };
}

export interface InboxClientConfig {
  readonly baseUrl: string;
  readonly customerToken: string;
  readonly feedId?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface InboxClient {
  fetch(status?: "all" | "unread" | "unseen"): Promise<InboxSnapshot>;
  markSeen(messageId: string): Promise<void>;
  markRead(messageId: string): Promise<void>;
  markInteracted(messageId: string): Promise<void>;
  archive(messageId: string): Promise<void>;
  markAllRead(): Promise<void>;
  getSnapshot(): InboxSnapshot;
  subscribe(listener: (snapshot: InboxSnapshot) => void): () => void;
}

type InboxStatus = "all" | "unread" | "unseen";

function matchesInboxStatus(m: InboxMessage, status: InboxStatus): boolean {
  if (m.archivedAt) return false;
  if (status === "unread") return !m.readAt;
  if (status === "unseen") return !m.seenAt;
  return true;
}

/**
 * Headless Persistent Bell Notification Feed client authenticated with a backend-minted Signed Customer Token.
 */
export function createInboxClient(config: InboxClientConfig): InboxClient {
  const fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const feedId = config.feedId ?? "default";
  const base = config.baseUrl.replace(/\/+$/, "");
  const listeners = new Set<(s: InboxSnapshot) => void>();
  const knownItemsById = new Map<string, InboxMessage>();
  let activeStatus: InboxStatus = "all";
  let revision = 0;
  let snapshot: InboxSnapshot = { items: [], metadata: { total_count: 0, unread_count: 0, unseen_count: 0 } };

  const notify = () => {
    for (const l of [...listeners]) l(snapshot);
  };

  const authHeaders = () => ({
    accept: "application/json",
    "content-type": "application/json",
    authorization: `Bearer ${config.customerToken}`,
  });

  const postAction = async (path: string) => {
    const res = await fetchFn(`${base}${path}`, { method: "POST", headers: authHeaders() });
    if (!res.ok) throw new Error(`Inbox request failed (${res.status}) on ${path}`);
  };

  const fetchSnapshot = async (status: InboxStatus = "all"): Promise<InboxSnapshot> => {
    const requestRev = ++revision;
    const qs = new URLSearchParams({ feedId, status }).toString();
    const res = await fetchFn(`${base}/v1/inbox?${qs}`, { method: "GET", headers: authHeaders() });
    if (!res.ok) throw new Error(`Inbox fetch failed (${res.status})`);
    const next = (await res.json()) as InboxSnapshot;
    if (requestRev !== revision) return snapshot;
    activeStatus = status;
    knownItemsById.clear();
    for (const item of next.items) knownItemsById.set(item.messageId, item);
    snapshot = next;
    notify();
    return snapshot;
  };

  const commitItemMutation = async (messageId: string, transform: (item: InboxMessage) => InboxMessage) => {
    const prev = knownItemsById.get(messageId);
    if (!prev) {
      revision += 1;
      try {
        await fetchSnapshot(activeStatus);
      } catch {
        // The POST mutation already succeeded; keep the incremented revision so older fetches cannot overwrite state.
      }
      return;
    }
    revision += 1;
    const next = transform(prev);
    knownItemsById.set(messageId, next);

    let archivedDelta = 0;
    let newlyRead = 0;
    let newlySeen = 0;
    if (!prev.archivedAt && next.archivedAt) {
      archivedDelta = 1;
      if (!prev.readAt) newlyRead = 1;
      if (!prev.seenAt) newlySeen = 1;
    } else if (!next.archivedAt) {
      if (!prev.readAt && next.readAt) newlyRead = 1;
      if (!prev.seenAt && next.seenAt) newlySeen = 1;
    }

    const updated: InboxMessage[] = [];
    for (const item of snapshot.items) {
      const current = item.messageId === messageId ? next : item;
      if (matchesInboxStatus(current, activeStatus)) updated.push(current);
    }

    const prevMeta = snapshot.metadata;
    snapshot = {
      items: updated,
      metadata: {
        total_count: Math.max(0, prevMeta.total_count - archivedDelta),
        unread_count: Math.max(0, prevMeta.unread_count - newlyRead),
        unseen_count: Math.max(0, prevMeta.unseen_count - newlySeen),
      },
    };
    notify();
  };

  return {
    fetch: fetchSnapshot,
    async markSeen(messageId: string): Promise<void> {
      await postAction(`/v1/inbox/${encodeURIComponent(messageId)}/seen`);
      const ts = new Date().toISOString();
      await commitItemMutation(messageId, (m) => ({ ...m, seenAt: m.seenAt ?? ts }));
    },
    async markRead(messageId: string): Promise<void> {
      await postAction(`/v1/inbox/${encodeURIComponent(messageId)}/read`);
      const ts = new Date().toISOString();
      await commitItemMutation(messageId, (m) => ({ ...m, seenAt: m.seenAt ?? ts, readAt: m.readAt ?? ts }));
    },
    async markInteracted(messageId: string): Promise<void> {
      await postAction(`/v1/inbox/${encodeURIComponent(messageId)}/interacted`);
      const ts = new Date().toISOString();
      await commitItemMutation(messageId, (m) => ({ ...m, seenAt: m.seenAt ?? ts, readAt: m.readAt ?? ts, interactedAt: m.interactedAt ?? ts }));
    },
    async archive(messageId: string): Promise<void> {
      await postAction(`/v1/inbox/${encodeURIComponent(messageId)}/archive`);
      const ts = new Date().toISOString();
      await commitItemMutation(messageId, (m) => ({ ...m, archivedAt: m.archivedAt ?? ts }));
    },
    async markAllRead(): Promise<void> {
      await postAction(`/v1/inbox/mark-all-read?feedId=${encodeURIComponent(feedId)}`);
      revision += 1;
      const ts = new Date().toISOString();
      for (const [id, prev] of knownItemsById) {
        if (!prev.archivedAt) {
          knownItemsById.set(id, { ...prev, seenAt: prev.seenAt ?? ts, readAt: prev.readAt ?? ts });
        }
      }
      const updated: InboxMessage[] = [];
      for (const item of snapshot.items) {
        const next = knownItemsById.get(item.messageId) ?? { ...item, seenAt: item.seenAt ?? ts, readAt: item.readAt ?? ts };
        if (matchesInboxStatus(next, activeStatus)) updated.push(next);
      }
      snapshot = {
        items: updated,
        metadata: {
          total_count: snapshot.metadata.total_count,
          unread_count: 0,
          unseen_count: 0,
        },
      };
      notify();
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
