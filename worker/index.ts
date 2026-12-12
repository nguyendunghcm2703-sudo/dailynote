import { sendPushNotification } from "@mmmike/web-push/send";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  PUSH_PUBLIC_KEY: string;
  PUSH_PRIVATE_KEY: string;
  PUSH_SUBJECT: string;
  SUBSCRIPTION_ENCRYPTION_KEY: string;
}

interface StoredSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function bytesToBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

async function encryptionKey(env: Env): Promise<CryptoKey> {
  const raw = base64UrlToBytes(env.SUBSCRIPTION_ENCRYPTION_KEY);
  if (raw.byteLength !== 32) throw new Error("Invalid encryption key configuration");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptSubscription(env: Env, subscription: StoredSubscription): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(subscription));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(env), plain);
  return bytesToBase64Url(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
}

async function decryptSubscription(env: Env, value: string): Promise<StoredSubscription> {
  const bytes = base64UrlToBytes(value);
  const iv = bytes.slice(0, 12);
  const cipher = bytes.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await encryptionKey(env), cipher);
  return JSON.parse(new TextDecoder().decode(plain)) as StoredSubscription;
}

function validPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    return host === "web.push.apple.com"
      || host.endsWith(".push.apple.com")
      || host === "fcm.googleapis.com"
      || host.endsWith(".push.services.mozilla.com")
      || host === "updates.push.services.mozilla.com";
  } catch {
    return false;
  }
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  // The read-only public-key endpoint may be requested without an Origin header by browsers.
  if (!origin) return request.method === "GET";
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") return null;
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 8192) return null;

    const reader = request.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 8192) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const body = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

async function authorizedRow(request: Request, env: Env, subscriptionId: string) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token.length < 40 || token.length > 128) return null;
  const tokenHash = await digest(token);
  return env.DB.prepare(
    "SELECT subscription_id, encrypted_subscription, token_hash, last_test_at FROM push_subscriptions WHERE subscription_id = ? AND token_hash = ?",
  ).bind(subscriptionId, tokenHash).first<{
    subscription_id: string;
    encrypted_subscription: string;
    token_hash: string;
    last_test_at: number | null;
  }>();
}

async function handleApi(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/api/push/config") {
    if (!env.PUSH_PUBLIC_KEY) return json({ enabled: false }, 503);
    return json({ enabled: true, publicKey: env.PUSH_PUBLIC_KEY });
  }

  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const body = await readJson(request);
  if (!body) return json({ error: "Invalid request" }, 400);

  if (url.pathname === "/api/push/subscribe") {
    const sub = body.subscription as StoredSubscription | undefined;
    const token = body.accessToken;
    if (typeof token !== "string" || token.length < 40 || token.length > 128) return json({ error: "Invalid request" }, 400);
    if (!sub || !validPushEndpoint(sub.endpoint) || typeof sub.keys?.p256dh !== "string" || typeof sub.keys?.auth !== "string") {
      return json({ error: "Invalid subscription" }, 400);
    }
    if (sub.keys.p256dh.length > 256 || sub.keys.auth.length > 256) return json({ error: "Invalid subscription" }, 400);

    const proposedSubscriptionId = crypto.randomUUID();
    const tokenHash = await digest(token);
    const encrypted = await encryptSubscription(env, sub);
    // The token hash is unique. Repeating a subscribe request after a lost response
    // returns the original ID instead of creating an orphaned second registration.
    const now = Date.now();
    await env.DB.prepare(
      "INSERT INTO push_subscriptions (subscription_id, encrypted_subscription, encryption_key_version, created_at, updated_at, token_hash) VALUES (?, ?, 1, ?, ?, ?) ON CONFLICT(token_hash) DO UPDATE SET encrypted_subscription = excluded.encrypted_subscription, encryption_key_version = excluded.encryption_key_version, updated_at = excluded.updated_at",
    ).bind(proposedSubscriptionId, encrypted, now, now, tokenHash).run();
    const saved = await env.DB.prepare(
      "SELECT subscription_id FROM push_subscriptions WHERE token_hash = ?",
    ).bind(tokenHash).first<{ subscription_id: string }>();
    if (!saved) return json({ error: "Could not save subscription" }, 503);
    return json({ subscriptionId: saved.subscription_id });
  }

  const subscriptionId = body.subscriptionId;
  if (typeof subscriptionId !== "string" || subscriptionId.length > 64) return json({ error: "Invalid request" }, 400);
  if (url.pathname === "/api/push/unsubscribe") {
    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token || token.length < 40 || token.length > 128) return json({ error: "Not found" }, 404);
    const tokenHash = await digest(token);
    await env.DB.prepare(
      "DELETE FROM push_reminder_jobs WHERE subscription_id = ? AND EXISTS (SELECT 1 FROM push_subscriptions WHERE subscription_id = ? AND token_hash = ?)",
    ).bind(subscriptionId, subscriptionId, tokenHash).run();
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE subscription_id = ? AND token_hash = ?").bind(subscriptionId, tokenHash).run();
    return json({ deleted: true });
  }

  const row = await authorizedRow(request, env, subscriptionId);
  if (!row) return json({ error: "Not found" }, 404);

  if (url.pathname === "/api/push/test") {
    const now = Date.now();
    // Claim the one-minute test window atomically so concurrent requests cannot bypass the limit.
    const rateLimit = await env.DB.prepare(
      "UPDATE push_subscriptions SET last_test_at = ? WHERE subscription_id = ? AND (last_test_at IS NULL OR last_test_at <= ?)",
    ).bind(now, subscriptionId, now - 60_000).run();
    if (!rateLimit.meta.changes) return json({ error: "Please wait before trying again" }, 429);
    try {
      const subscription = await decryptSubscription(env, row.encrypted_subscription);
      const delivered = await sendPushNotification(
        subscription,
        { title: "DailyNote", body: "Đây là thông báo thử nghiệm.", url: "/" },
        { publicKey: env.PUSH_PUBLIC_KEY, privateKey: env.PUSH_PRIVATE_KEY, subject: env.PUSH_SUBJECT },
      );
      if (!delivered) {
        await env.DB.prepare("DELETE FROM push_reminder_jobs WHERE subscription_id = ?").bind(subscriptionId).run();
        await env.DB.prepare("DELETE FROM push_subscriptions WHERE subscription_id = ?").bind(subscriptionId).run();
        return json({ delivered: false, removed: true });
      }
      return json({ delivered: true });
    } catch {
      return json({ error: "Could not send test notification" }, 502);
    }
  }

  if (url.pathname === "/api/push/schedule") {
    const dueAt = body.dueAt;
    const jobId = body.jobId;
    if (typeof dueAt !== "number" || !Number.isSafeInteger(dueAt) || dueAt < Date.now() - 60_000 || dueAt > Date.now() + 366 * 24 * 60 * 60 * 1000) {
      return json({ error: "Invalid reminder time" }, 400);
    }
    if (typeof jobId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
      return json({ error: "Invalid reminder job" }, 400);
    }
    await env.DB.prepare(
      "INSERT OR IGNORE INTO push_reminder_jobs (job_id, subscription_id, due_at, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
    ).bind(jobId, subscriptionId, dueAt, Date.now()).run();
    const saved = await env.DB.prepare(
      "SELECT subscription_id, due_at, status FROM push_reminder_jobs WHERE job_id = ?",
    ).bind(jobId).first<{ subscription_id: string; due_at: number; status: string }>();
    if (!saved || saved.subscription_id !== subscriptionId || saved.due_at !== dueAt || saved.status !== "pending") {
      return json({ error: "Reminder job conflict" }, 409);
    }
    return json({ jobId });
  }

  if (url.pathname === "/api/push/cancel") {
    const jobId = body.jobId;
    if (typeof jobId !== "string" || jobId.length > 64) return json({ error: "Invalid request" }, 400);
    await env.DB.prepare(
      "UPDATE push_reminder_jobs SET status = 'cancelled' WHERE job_id = ? AND subscription_id = ? AND status = 'pending'",
    ).bind(jobId, subscriptionId).run();
    return json({ cancelled: true });
  }

  return json({ error: "Not found" }, 404);
}

async function deliverDueJobs(env: Env): Promise<void> {
  const now = Date.now();
  // Keep completed/cancelled scheduling metadata only briefly.
  await env.DB.prepare("DELETE FROM push_reminder_jobs WHERE status IN ('sent', 'cancelled') AND created_at < ?")
    .bind(now - 30 * 24 * 60 * 60 * 1000).run();
  const due = await env.DB.prepare(
    "SELECT j.job_id, j.subscription_id, j.attempts, s.encrypted_subscription FROM push_reminder_jobs j JOIN push_subscriptions s ON s.subscription_id = j.subscription_id WHERE j.status = 'pending' AND j.due_at <= ? AND (j.lease_until IS NULL OR j.lease_until <= ?) ORDER BY j.due_at LIMIT 50",
  ).bind(now, now).all<{
    job_id: string;
    subscription_id: string;
    attempts: number;
    encrypted_subscription: string;
  }>();

  for (const job of due.results || []) {
    const leaseUntil = now + 2 * 60_000;
    const claim = await env.DB.prepare(
      "UPDATE push_reminder_jobs SET lease_until = ? WHERE job_id = ? AND status = 'pending' AND (lease_until IS NULL OR lease_until <= ?)",
    ).bind(leaseUntil, job.job_id, now).run();
    if (!claim.meta.changes) continue;

    try {
      const subscription = await decryptSubscription(env, job.encrypted_subscription);
      const delivered = await sendPushNotification(
        subscription,
        { title: "DailyNote", body: "Bạn có một lời nhắc.", url: "/" },
        { publicKey: env.PUSH_PUBLIC_KEY, privateKey: env.PUSH_PRIVATE_KEY, subject: env.PUSH_SUBJECT },
      );
      if (delivered) {
        await env.DB.prepare("UPDATE push_reminder_jobs SET status = 'sent', sent_at = ?, lease_until = NULL WHERE job_id = ? AND status = 'pending'").bind(now, job.job_id).run();
      } else {
        await env.DB.prepare("DELETE FROM push_reminder_jobs WHERE subscription_id = ?").bind(job.subscription_id).run();
        await env.DB.prepare("DELETE FROM push_subscriptions WHERE subscription_id = ?").bind(job.subscription_id).run();
      }
    } catch {
      const attempts = job.attempts + 1;
      if (attempts >= 5) {
        await env.DB.prepare("UPDATE push_reminder_jobs SET status = 'cancelled', attempts = ?, lease_until = NULL WHERE job_id = ?").bind(attempts, job.job_id).run();
      } else {
        await env.DB.prepare("UPDATE push_reminder_jobs SET attempts = ?, due_at = ?, lease_until = NULL WHERE job_id = ? AND status = 'pending'").bind(attempts, now + 5 * 60_000, job.job_id).run();
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/push/")) {
      try {
        return await handleApi(request, env);
      } catch {
        return json({ error: "Service temporarily unavailable" }, 503);
      }
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(deliverDueJobs(env));
  },
};
