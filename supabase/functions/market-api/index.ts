import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CLIENT = Deno.env.get("POCU_MARKET_OIDC_CLIENT_ID") ?? "pocu-market-prod";
const ISSUER = "https://pocubrand.github.io/pocu-id/";
const JWKS = createRemoteJWKSet(new URL("https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/jwks"));
const db = createClient(URL_, KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const origins = new Set(["https://pocubrand.github.io", "http://localhost:5173", "http://127.0.0.1:5173"]);
const headers = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && origins.has(o) ? o : "https://pocubrand.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-request-id, idempotency-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
});
const json = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), {
  status: s, headers: { ...headers(o), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const err = (s: number, c: string, m: string, o: string | null) => json({ code: c, message: m }, s, o);

function newProductApiKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return "pocu_" + hex;
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function auth(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  if (!CLIENT) throw new Error("CLIENT_NOT_CONFIGURED");
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(h.slice(7), JWKS, {
      issuer: ISSUER, audience: CLIENT, algorithms: ["RS256"], clockTolerance: 5,
    }));
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name.startsWith("JWT") || name.startsWith("JWS") || name.startsWith("JWKS")) return null;
    throw error;
  }
  if (payload.token_use !== "access" || typeof payload.sub !== "string" || !payload.sub) return null;
  return { sub: payload.sub, token: h.slice(7) };
}

async function customer(sub: string, token: string) {
  const r = await fetch("https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/userinfo", {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
  });
  if (!r.ok) throw new Error("USERINFO_INVALID");
  const p = await r.json();
  if (p.sub !== sub) throw new Error("SUBJECT_MISMATCH");
  const { data, error } = await db.rpc("market_sync_customer_v1", {
    p_pocu_subject: sub,
    p_email: typeof p.email === "string" ? p.email : null,
    p_username: typeof p.preferred_username === "string" ? p.preferred_username : null,
    p_display_name: typeof p.name === "string" ? p.name : null,
    p_avatar_url: typeof p.picture === "string" ? p.picture : null,
  });
  if (error) throw error;
  return data as string;
}

async function createCustomerNotification(customerId: string, type: string, title: string, body: string, dedupeKey: string, targetPath = "/dashboard/orders/") {
  const { error } = await db.rpc("market_create_customer_notification_v1", {
    p_customer_id: customerId, p_type: type, p_title: title, p_body: body,
    p_target_path: targetPath, p_dedupe_key: dedupeKey,
  });
  if (error) throw error;
}
async function getOrderNotificationContext(orderId: string): Promise<{ customerId: string; orderNumber: string; status: string } | null> {
  const { data, error } = await db.rpc("market_notification_order_context_v1", { p_order_id: orderId });
  if (error) throw error;
  return data ?? null;
}
async function isAdminIdentity(subject: string, token: string) {
  const identity = await fetch("https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/userinfo", {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
  });
  if (!identity.ok) throw new Error("USERINFO_INVALID");
  const profile = await identity.json();
  if (profile.sub !== subject) throw new Error("SUBJECT_MISMATCH");
  const { data, error } = await db.auth.admin.getUserById(subject);
  if (error) throw error;
  return data.user?.app_metadata?.pocu_role === "admin";
}

Deno.serve(async (req: Request) => {
  const o = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(o) });
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const route = (parts[0] === "market-api" ? parts.slice(1) : parts).join("/");
  try {
    if (req.method === "GET" && route === "health") {
      return json({ ok: true, service: "pocu-market-api", version: 20 }, 200, o);
    }
    if (req.method === "GET" && route === "v1/catalog") {
      const { data, error } = await db.rpc("market_catalog_v1");
      if (error) throw error;
      return json(data ?? { categories: [], services: [] }, 200, o);
    }
    if (req.method === "GET" && route === "v1/me/admin-access") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      return json({ isAdmin: await isAdminIdentity(a.sub, a.token) }, 200, o);
    }
    if (req.method === "POST" && route === "v1/admin/categories") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u043e\u0435 \u0442\u0435\u043b\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "\u041e\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044f \u043e\u0431\u044a\u0435\u043a\u0442 \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o);
      const b = body as Record<string, unknown>;
      const categoryId = typeof b.categoryId === "string" ? b.categoryId : null;
      if (categoryId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(categoryId)) return err(400, "INVALID_CATEGORY_ID", "Invalid category ID.", o);
      if (!b.category || typeof b.category !== "object" || Array.isArray(b.category)) return err(400, "INVALID_CATEGORY", "A category object is required.", o);
      const { data, error } = await db.rpc("market_admin_save_category_v1", { p_actor_subject: a.sub, p_category_id: categoryId, p_payload: b.category });
      if (error) {
        if (error.message === "CATEGORY_NOT_FOUND") return err(404, "CATEGORY_NOT_FOUND", "Category not found.", o);
        if (error.message === "CATEGORY_SLUG_TAKEN") return err(409, "CATEGORY_SLUG_TAKEN", "This category slug is already in use.", o);
        if (error.message.startsWith("INVALID_")) return err(400, "CATEGORY_VALIDATION_FAILED", "Check the category details.", o);
        throw error;
      }
      return json({ category: data }, 200, o);
    }
    if (req.method === "GET" && route === "v1/admin/catalog") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      const { data, error } = await db.rpc("market_admin_catalog_v1");
      if (error) throw error;
      return json(data ?? { categories: [], services: [] }, 200, o);
    }
    const coverRoute = route.match(/^v1\/admin\/services\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/cover$/i);
    if (req.method === "POST" && coverRoute) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return err(400, "COVER_REQUIRED", "Select a cover image.", o);
      if (!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type)) return err(400, "COVER_TYPE_INVALID", "Use JPG, PNG, WebP, or AVIF.", o);
      if (file.size > 5 * 1024 * 1024) return err(400, "COVER_TOO_LARGE", "Cover image must be 5 MB or smaller.", o);
      const serviceId = coverRoute[1];
      const ext = ({ "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/avif":"avif" } as Record<string,string>)[file.type];
      const path = "service-covers/" + serviceId + "/" + crypto.randomUUID() + "." + ext;
      const { error: uploadError } = await db.storage.from("market-service-covers").upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false, cacheControl: "31536000" });
      if (uploadError) throw uploadError;
      const { data, error } = await db.rpc("market_admin_set_service_cover_v1", { p_actor_subject: a.sub, p_service_id: serviceId, p_cover_path: path });
      if (error) {
        await db.storage.from("market-service-covers").remove([path]);
        if (error.message === "SERVICE_NOT_FOUND") return err(404, "SERVICE_NOT_FOUND", "Service not found.", o);
        throw error;
      }
      const { data: publicData } = db.storage.from("market-service-covers").getPublicUrl(path);
      return json({ coverPath: path, coverUrl: publicData.publicUrl, result: data }, 200, o);
    }
    if (req.method === "POST" && route === "v1/admin/services") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u043e\u0435 \u0442\u0435\u043b\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "\u041e\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044f \u043e\u0431\u044a\u0435\u043a\u0442 \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o);
      const b = body as Record<string, unknown>;
      const serviceId = typeof b.serviceId === "string" ? b.serviceId : null;
      if (serviceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(serviceId)) return err(400, "INVALID_SERVICE_ID", "Invalid service ID.", o);
      if (!b.service || typeof b.service !== "object" || Array.isArray(b.service)) return err(400, "INVALID_SERVICE", "A service object is required.", o);
      const { data, error } = await db.rpc("market_admin_save_service_v1", { p_actor_subject: a.sub, p_service_id: serviceId, p_payload: b.service });
      if (error) {
        if (error.message === "SERVICE_NOT_FOUND") return err(404, "SERVICE_NOT_FOUND", "Service not found.", o);
        if (error.message === "SERVICE_SLUG_TAKEN") return err(409, "SERVICE_SLUG_TAKEN", "This service slug is already in use.", o);
        if (error.message === "CATEGORY_NOT_AVAILABLE") return err(400, "CATEGORY_NOT_AVAILABLE", "The selected category is unavailable.", o);
        if (error.message.startsWith("INVALID_") || error.message.startsWith("UNSUPPORTED_") || error.message.startsWith("FIELD_") || error.message.startsWith("REQUIRED_")) return err(400, "SERVICE_VALIDATION_FAILED", "Check the service details and form fields.", o);
        throw error;
      }
      return json({ service: data }, 200, o);
    }
    if (req.method === "GET" && ["v1/admin/customers", "v1/admin/audit", "v1/admin/analytics"].includes(route)) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      if (route === "v1/admin/analytics") {
        const { data, error } = await db.rpc("market_admin_analytics_v1");
        if (error) throw error;
        return json({ analytics: data ?? {} }, 200, o);
      }
      const url = new URL(req.url);
      const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "50", 10) || 50));
      const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0);
      if (route === "v1/admin/customers") {
        const { data, error } = await db.rpc("market_admin_customers_v1", { p_limit: limit, p_offset: offset });
        if (error) throw error;
        return json({ customers: data ?? [], limit, offset }, 200, o);
      }
      const { data, error } = await db.rpc("market_admin_audit_v1", { p_limit: limit, p_offset: offset });
      if (error) throw error;
      return json({ entries: data ?? [], limit, offset }, 200, o);
    }
    if (req.method === "POST" && /^v1\/admin\/orders\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/status$/i.test(route)) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u043e\u0435 \u0442\u0435\u043b\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "\u041e\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044f \u043e\u0431\u044a\u0435\u043a\u0442 \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o);
      const nextStatus = (body as Record<string, unknown>).status;
      if (typeof nextStatus !== "string" || !["accepted", "waiting_for_customer", "in_progress", "completed", "cancelled"].includes(nextStatus)) return err(400, "INVALID_ORDER_STATUS", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u044b\u0439 \u0441\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043a\u0430\u0437\u0430.", o);
      const orderId = route.split("/")[3];
      const { data, error } = await db.rpc("market_admin_transition_order_v1", { p_order_id: orderId, p_actor_subject: a.sub, p_new_status: nextStatus });
      if (error) {
        if (error.message === "ORDER_NOT_FOUND") return err(404, "ORDER_NOT_FOUND", "\u0417\u0430\u043a\u0430\u0437 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.", o);
        if (error.message === "INVALID_STATUS_TRANSITION") return err(409, "INVALID_STATUS_TRANSITION", "\u041d\u0435\u043b\u044c\u0437\u044f \u0432\u044b\u043f\u043e\u043b\u043d\u0438\u0442\u044c \u0442\u0430\u043a\u043e\u0439 \u043f\u0435\u0440\u0435\u0445\u043e\u0434 \u0441\u0442\u0430\u0442\u0443\u0441\u0430.", o);
        if (error.message === "INVALID_ORDER_STATUS") return err(400, "INVALID_ORDER_STATUS", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u044b\u0439 \u0441\u0442\u0430\u0442\u0443\u0441.", o);
        throw error;
      }
      const notificationContext = await getOrderNotificationContext(orderId);
      if (notificationContext) {
        const statusNames: Record<string, string> = { accepted: "принят", waiting_for_customer: "ожидает уточнения", in_progress: "в работе", completed: "завершён", cancelled: "отменён" };
        await createCustomerNotification(notificationContext.customerId, "order_status", "Изменился статус заказа №" + notificationContext.orderNumber, "Заказ " + (statusNames[nextStatus] ?? nextStatus) + ".", "order-status:" + orderId + ":" + nextStatus + ":" + String(data?.updatedAt ?? ""));
      }
      return json({ order: data }, 200, o);
    }
    if (req.method === "GET" && (route === "v1/admin/overview" || route === "v1/admin/orders")) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      if (route === "v1/admin/overview") {
        const { data, error } = await db.rpc("market_admin_overview_v1");
        if (error) throw error;
        return json(data ?? {}, 200, o);
      }
      const url = new URL(req.url);
      const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "50", 10) || 50));
      const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0);
      const { data, error } = await db.rpc("market_admin_orders_v1", { p_limit: limit, p_offset: offset });
      if (error) throw error;
      return json({ orders: data ?? [], limit, offset }, 200, o);
    }
    const conversation = route.match(/^v1\/(me|admin)\/orders\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/messages$/i);
    if (conversation && (req.method === "GET" || req.method === "POST")) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      const isAdminRoute = conversation[1] === "admin";
      if (isAdminRoute && !await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "\u0414\u043e\u0441\u0442\u0443\u043f \u0437\u0430\u043a\u0440\u044b\u0442.", o);
      if (!isAdminRoute) await customer(a.sub, a.token);
      const orderId = conversation[2];
      if (req.method === "GET") {
        const { data, error } = await db.rpc("market_order_messages_v1", { p_pocu_subject: a.sub, p_order_id: orderId, p_is_admin: isAdminRoute });
        if (error) throw error;
        if (!data) return err(404, "ORDER_NOT_AVAILABLE", "\u0417\u0430\u043a\u0430\u0437 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d \u0438\u043b\u0438 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d.", o);
        return json(data, 200, o);
      }
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u043e\u0435 \u0442\u0435\u043b\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "\u041e\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044f \u043e\u0431\u044a\u0435\u043a\u0442 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f.", o);
      const payload = body as Record<string, unknown>;
      if (typeof payload.body !== "string" || !payload.body.trim() || payload.body.length > 5000) return err(400, "INVALID_MESSAGE_BODY", "\u0422\u0435\u043a\u0441\u0442 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f \u0434\u043e\u043b\u0436\u0435\u043d \u0431\u044b\u0442\u044c \u043e\u0442 1 \u0434\u043e 5000 \u0441\u0438\u043c\u0432\u043e\u043b\u043e\u0432.", o);
      const isInternal = isAdminRoute && payload.isInternal === true;
      const { data, error } = await db.rpc("market_send_order_message_v1", { p_pocu_subject: a.sub, p_order_id: orderId, p_body: payload.body, p_is_admin: isAdminRoute, p_is_internal: isInternal });
      if (error) {
        if (error.message === "ORDER_NOT_AVAILABLE") return err(404, "ORDER_NOT_AVAILABLE", "\u0417\u0430\u043a\u0430\u0437 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d \u0438\u043b\u0438 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d.", o);
        if (error.message === "INVALID_MESSAGE_BODY") return err(400, "INVALID_MESSAGE_BODY", "\u041f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 \u0442\u0435\u043a\u0441\u0442 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f.", o);
        throw error;
      }
      if (isAdminRoute && !isInternal && data?.id) {
        const notificationContext = await getOrderNotificationContext(orderId);
        if (notificationContext) await createCustomerNotification(notificationContext.customerId, "message", "Новое сообщение по заказу №" + notificationContext.orderNumber, "Команда Pocu Market ответила в переписке по вашему заказу.", "order-message:" + data.id);
      }
      return json({ message: data }, 201, o);
    }
    if (req.method === "POST" && route === "v1/coins/events") {
      const bearer = req.headers.get("authorization") ?? "";
      const apiKey = bearer.startsWith("Bearer ") ? bearer.slice(7).trim() : "";
      if (!/^pocu_[0-9a-f]{64}$/.test(apiKey)) return err(401, "PRODUCT_AUTH_REQUIRED", "A valid product API key is required.", o);
      const keyHash = await sha256Hex(apiKey);
      const { data: clientData, error: clientError } = await db.rpc("pocu_coins_auth_product_client_v1", { p_key_hash: keyHash });
      if (clientError) throw clientError;
      if (!clientData || typeof clientData.productKey !== "string") return err(401, "PRODUCT_AUTH_REQUIRED", "The product API key is invalid or disabled.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "An event object is required.", o);
      const b = body as Record<string, unknown>;
      if (b.event !== "order_completed") return err(400, "INVALID_EVENT", "Unsupported Pocu Coins event.", o);
      if (typeof b.subject !== "string" || !b.subject.trim() || b.subject.length > 256) return err(400, "INVALID_SUBJECT", "A valid Pocu ID subject is required.", o);
      if (typeof b.sourceReference !== "string" || !b.sourceReference.trim() || b.sourceReference.length > 200) return err(400, "INVALID_SOURCE_REFERENCE", "A source reference up to 200 characters is required.", o);
      const { data, error } = await db.rpc("pocu_coins_apply_event_rule_v1", {
        p_event: b.event, p_pocu_subject: b.subject.trim(),
        p_source_product: clientData.productKey, p_source_reference: b.sourceReference.trim(),
      });
      if (error) {
        if (error.message.startsWith("INVALID_")) return err(400, error.message, "Check the Pocu Coins event details.", o);
        if (error.message === "RULE_IDEMPOTENCY_CONFLICT") return err(409, "RULE_IDEMPOTENCY_CONFLICT", "This source reference was already used for a different award.", o);
        throw error;
      }
      return json({ product: clientData.productKey, awards: data ?? [] }, 200, o);
    }
    if (req.method === "GET" && route === "v1/admin/coins/clients") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      const { data, error } = await db.rpc("pocu_coins_admin_list_product_clients_v1");
      if (error) throw error;
      return json(data ?? { clients: [] }, 200, o);
    }
    if (req.method === "POST" && route === "v1/admin/coins/clients") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "A product client object is required.", o);
      const b = body as Record<string, unknown>;
      if (typeof b.productKey !== "string" || !/^[a-z0-9][a-z0-9_-]{2,63}$/.test(b.productKey)) return err(400, "INVALID_PRODUCT_KEY", "Product key must be 3–64 lowercase letters, digits, hyphens or underscores.", o);
      if (typeof b.name !== "string" || b.name.trim().length < 3 || b.name.trim().length > 100) return err(400, "INVALID_PRODUCT_NAME", "Product name must be 3–100 characters.", o);
      const apiKey = newProductApiKey();
      const keyHash = await sha256Hex(apiKey);
      const { data, error } = await db.rpc("pocu_coins_admin_create_product_client_v1", {
        p_actor_subject: a.sub, p_product_key: b.productKey, p_name: b.name.trim(),
        p_key_hash: keyHash, p_key_prefix: apiKey.slice(0, 13),
      });
      if (error) {
        if (error.code === "23505") return err(409, "PRODUCT_KEY_EXISTS", "This product key is already registered.", o);
        if (error.message.startsWith("INVALID_")) return err(400, error.message, "Check the product details.", o);
        throw error;
      }
      return json({ client: data, apiKey }, 201, o);
    }
    const clientStatus = route.match(/^v1\/admin\/coins\/clients\/([a-z0-9][a-z0-9_-]{2,63})\/status$/);
    if (req.method === "POST" && clientStatus) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || typeof (body as Record<string, unknown>).isActive !== "boolean") return err(400, "INVALID_STATUS", "isActive must be a boolean.", o);
      const { data, error } = await db.rpc("pocu_coins_admin_set_product_client_status_v1", {
        p_actor_subject: a.sub, p_product_key: clientStatus[1],
        p_is_active: (body as Record<string, unknown>).isActive,
      });
      if (error) {
        if (error.message === "PRODUCT_CLIENT_NOT_FOUND") return err(404, "PRODUCT_CLIENT_NOT_FOUND", "Product integration was not found.", o);
        if (error.message.startsWith("INVALID_")) return err(400, error.message, "Check the product status.", o);
        throw error;
      }
      return json({ client: data }, 200, o);
    }
    const clientRotate = route.match(/^v1\/admin\/coins\/clients\/([a-z0-9][a-z0-9_-]{2,63})\/rotate$/);
    if (req.method === "POST" && clientRotate) {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      const apiKey = newProductApiKey();
      const keyHash = await sha256Hex(apiKey);
      const { data, error } = await db.rpc("pocu_coins_admin_rotate_product_client_key_v1", {
        p_actor_subject: a.sub, p_product_key: clientRotate[1],
        p_key_hash: keyHash, p_key_prefix: apiKey.slice(0, 13),
      });
      if (error) {
        if (error.message === "PRODUCT_CLIENT_NOT_FOUND") return err(404, "PRODUCT_CLIENT_NOT_FOUND", "Product integration was not found.", o);
        if (error.message.startsWith("INVALID_")) return err(400, error.message, "Check the product details.", o);
        throw error;
      }
      return json({ client: data, apiKey }, 200, o);
    }
    if (req.method === "GET" && route === "v1/admin/coins/rules") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      const { data, error } = await db.rpc("pocu_coins_admin_list_rules_v1");
      if (error) throw error;
      return json(data ?? { rules: [] }, 200, o);
    }
    if (req.method === "POST" && route === "v1/admin/coins/rules") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "A rule object is required.", o);
      const b = body as Record<string, unknown>;
      if (typeof b.ruleKey !== "string" || !/^[a-z0-9][a-z0-9_-]{2,63}$/.test(b.ruleKey)) return err(400, "INVALID_RULE_KEY", "Rule key must be 3–64 lowercase letters, digits, hyphens or underscores.", o);
      if (typeof b.name !== "string" || b.name.trim().length < 3 || b.name.trim().length > 100) return err(400, "INVALID_RULE_NAME", "Rule name must be 3–100 characters.", o);
      if (typeof b.description !== "string" || b.description.length > 500) return err(400, "INVALID_RULE_DESCRIPTION", "Rule description must not exceed 500 characters.", o);
      if (typeof b.amount !== "number" || !Number.isSafeInteger(b.amount) || b.amount < 1 || b.amount > 1000000) return err(400, "INVALID_RULE_AMOUNT", "Rule amount must be an integer from 1 to 1,000,000.", o);
      if (typeof b.isActive !== "boolean") return err(400, "INVALID_RULE_STATUS", "Rule active state is required.", o);
      if (b.event !== "order_completed") return err(400, "INVALID_RULE_EVENT", "Unsupported bonus event.", o);
      const startsAt = b.startsAt === null ? null : typeof b.startsAt === "string" && Number.isFinite(Date.parse(b.startsAt)) ? new Date(b.startsAt).toISOString() : undefined;
      const endsAt = b.endsAt === null ? null : typeof b.endsAt === "string" && Number.isFinite(Date.parse(b.endsAt)) ? new Date(b.endsAt).toISOString() : undefined;
      if (startsAt === undefined || endsAt === undefined) return err(400, "INVALID_RULE_WINDOW", "Rule dates must be valid ISO timestamps or null.", o);
      if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) return err(400, "INVALID_RULE_WINDOW", "Rule end must be later than its start.", o);
      const { data, error } = await db.rpc("pocu_coins_admin_save_rule_v1", {
        p_actor_subject: a.sub, p_rule_key: b.ruleKey, p_name: b.name.trim(),
        p_description: b.description.trim(), p_amount: b.amount, p_is_active: b.isActive,
        p_starts_at: startsAt, p_ends_at: endsAt, p_event: b.event,
      });
      if (error) {
        if (error.message.startsWith("INVALID_")) return err(400, error.message, "Check the bonus rule details.", o);
        throw error;
      }
      return json({ rule: data }, 200, o);
    }
    if (req.method === "GET" && route === "v1/admin/coins/wallet") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      const subject = new URL(req.url).searchParams.get("subject") ?? "";
      if (!subject.trim() || subject.length > 256) return err(400, "INVALID_SUBJECT", "A valid Pocu ID subject is required.", o);
      const { data, error } = await db.rpc("pocu_coins_my_wallet_v1", { p_pocu_subject: subject });
      if (error) throw error;
      return json({ wallet: data ?? { hasAccount: false, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0, status: "not_created", currencyCode: "PCOIN", entries: [] } }, 200, o);
    }
    if (req.method === "POST" && route === "v1/admin/coins/adjust") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Sign in with Pocu ID.", o);
      if (!await isAdminIdentity(a.sub, a.token)) return err(403, "ADMIN_REQUIRED", "Access denied.", o);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "An adjustment object is required.", o);
      const b = body as Record<string, unknown>;
      const key = req.headers.get("idempotency-key") ?? "";
      if (typeof b.subject !== "string" || !b.subject.trim() || b.subject.length > 256) return err(400, "INVALID_SUBJECT", "A valid Pocu ID subject is required.", o);
      if (typeof b.amount !== "number" || !Number.isSafeInteger(b.amount) || b.amount === 0 || Math.abs(b.amount) > 1000000) return err(400, "INVALID_AMOUNT", "Amount must be a non-zero integer within the allowed limit.", o);
      if (typeof b.reason !== "string" || b.reason.trim().length < 3 || b.reason.trim().length > 500) return err(400, "INVALID_REASON", "A reason between 3 and 500 characters is required.", o);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return err(400, "INVALID_IDEMPOTENCY_KEY", "A valid idempotency key is required.", o);
      const { data, error } = await db.rpc("pocu_coins_admin_adjust_v1", {
        p_actor_subject: a.sub, p_pocu_subject: b.subject.trim(), p_amount: b.amount,
        p_reason: b.reason.trim(), p_idempotency_key: key,
      });
      if (error) {
        if (error.message === "Insufficient Pocu Coins balance") return err(409, "INSUFFICIENT_BALANCE", "There are not enough Pocu Coins for this debit.", o);
        if (error.message === "Pocu Coins account is not active") return err(409, "COINS_ACCOUNT_INACTIVE", "The wallet is not active.", o);
        if (error.message === "IDEMPOTENCY_KEY_REUSED") return err(409, "IDEMPOTENCY_KEY_REUSED", "This operation key was already used for a different adjustment.", o);
        if (error.message.startsWith("INVALID_")) return err(400, "COINS_VALIDATION_FAILED", "Check the adjustment details.", o);
        throw error;
      }
      return json({ entry: data }, data?.replayed ? 200 : 201, o);
    }
    if (req.method === "GET" && route === "v1/me/coins") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      const { data, error } = await db.rpc("pocu_coins_my_wallet_v1", { p_pocu_subject: a.sub });
      if (error) throw error;
      return json({ wallet: data ?? { hasAccount: false, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0, status: "not_created", entries: [] } }, 200, o);
    }
    if (req.method === "GET" && route === "v1/me/orders") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      await customer(a.sub, a.token);
      const { data, error } = await db.rpc("market_customer_orders_v1", { p_pocu_subject: a.sub });
      if (error) throw error;
      return json({ orders: data ?? [] }, 200, o);
    }
    if (req.method === "GET" && route === "v1/me/notifications") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Войдите через Pocu ID.", o);
      await customer(a.sub, a.token);
      const { data, error } = await db.rpc("market_customer_notifications_v1", { p_pocu_subject: a.sub });
      if (error) throw error;
      return json(data ?? { notifications: [], unreadCount: 0 }, 200, o);
    }
    if (req.method === "POST" && route === "v1/me/notifications/read") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "Войдите через Pocu ID.", o);
      await customer(a.sub, a.token);
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "Invalid request body.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "An object is required.", o);
      const ids = (body as Record<string, unknown>).ids;
      if (ids !== null && ids !== undefined && (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))) {
        return err(400, "INVALID_NOTIFICATION_IDS", "Provide up to 100 valid notification IDs, or null to mark all as read.", o);
      }
      const { data, error } = await db.rpc("market_customer_notifications_mark_read_v1", {
        p_pocu_subject: a.sub, p_notification_ids: Array.isArray(ids) ? ids : null,
      });
      if (error) throw error;
      return json({ updated: Number(data ?? 0) }, 200, o);
    }
    if (req.method === "POST" && route === "v1/orders") {
      const a = await auth(req);
      if (!a) return err(401, "AUTH_REQUIRED", "\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID.", o);
      const customerId = await customer(a.sub, a.token);
      const idempotencyKey = req.headers.get("idempotency-key") ?? "";
      let body: unknown;
      try { body = await req.json(); } catch { return err(400, "INVALID_JSON", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u043e\u0435 \u0442\u0435\u043b\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u0430.", o); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "INVALID_BODY", "\u041e\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044f \u043e\u0431\u044a\u0435\u043a\u0442 \u0437\u0430\u043a\u0430\u0437\u0430.", o);
      const b = body as Record<string, unknown>;
      if (typeof b.serviceId !== "string" || !Array.isArray(b.answers)) return err(400, "INVALID_ORDER", "\u041d\u0435 \u0443\u043a\u0430\u0437\u0430\u043d\u0430 \u0443\u0441\u043b\u0443\u0433\u0430 \u0438\u043b\u0438 \u043e\u0442\u0432\u0435\u0442\u044b \u0444\u043e\u0440\u043c\u044b.", o);
      const answers: Record<string, unknown> = {};
      for (const answer of b.answers) {
        if (!answer || typeof answer !== "object" || Array.isArray(answer)) return err(400, "INVALID_ANSWER", "\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u044b\u0439 \u043e\u0442\u0432\u0435\u0442 \u0444\u043e\u0440\u043c\u044b.", o);
        const item = answer as Record<string, unknown>;
        if (typeof item.fieldKey !== "string" || !item.fieldKey || Object.hasOwn(answers, item.fieldKey)) return err(400, "DUPLICATE_ANSWER", "\u041f\u0443\u0441\u0442\u043e\u0439 \u0438\u043b\u0438 \u043f\u043e\u0432\u0442\u043e\u0440\u044f\u044e\u0449\u0438\u0439\u0441\u044f \u043a\u043b\u044e\u0447 \u043f\u043e\u043b\u044f.", o);
        answers[item.fieldKey] = item.value;
      }
      const { data, error } = await db.rpc("market_create_order_v1", {
        p_pocu_subject: a.sub,
        p_service_id: b.serviceId,
        p_answers: answers,
        p_customer_note: typeof b.customerNote === "string" ? b.customerNote : null,
        p_idempotency_key: idempotencyKey,
      });
      if (error) {
        const m = error.message ?? "";
        if (m === "SERVICE_NOT_AVAILABLE") return err(404, "SERVICE_NOT_AVAILABLE", "\u0423\u0441\u043b\u0443\u0433\u0430 \u0431\u043e\u043b\u044c\u0448\u0435 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u043d\u0430.", o);
        if (m === "IDEMPOTENCY_KEY_REUSED") return err(409, "IDEMPOTENCY_KEY_REUSED", "\u041a\u043b\u044e\u0447 \u0437\u0430\u043f\u0440\u043e\u0441\u0430 \u0443\u0436\u0435 \u0438\u0441\u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u043d \u0434\u043b\u044f \u0434\u0440\u0443\u0433\u043e\u0433\u043e \u0437\u0430\u043a\u0430\u0437\u0430.", o);
        if (m.startsWith("REQUIRED_") || m.startsWith("INVALID_") || m.startsWith("FIELD_") || m.startsWith("NUMBER_") || m.startsWith("UNKNOWN_") || m.startsWith("FILE_UPLOAD_") || m.startsWith("UNSUPPORTED_") || m === "ANSWERS_MUST_BE_OBJECT" || m === "CUSTOMER_NOTE_TOO_LONG") return err(400, "ORDER_VALIDATION_FAILED", "\u041f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 \u0437\u0430\u043f\u043e\u043b\u043d\u0435\u043d\u0438\u0435 \u0444\u043e\u0440\u043c\u044b \u0437\u0430\u043a\u0430\u0437\u0430.", o);
        throw error;
      }
      await createCustomerNotification(customerId, "order_created", "Заявка №" + data.publicNumber + " отправлена", "Мы получили вашу заявку и скоро вернёмся с обновлением.", "order-created:" + data.id);
      return json({ order: data }, 201, o);
    }
    return err(404, "NOT_FOUND", "\u041c\u0430\u0440\u0448\u0440\u0443\u0442 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.", o);
  } catch (e) {
    const m = e instanceof Error ? e.message : "UNKNOWN";
    if (m === "CLIENT_NOT_CONFIGURED") return err(503, "AUTH_NOT_CONFIGURED", "OAuth-client Market is not configured in Pocu ID yet.", o);
    if (m === "USERINFO_INVALID" || m === "SUBJECT_MISMATCH") return err(401, "INVALID_IDENTITY", "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044c \u043f\u0440\u043e\u0444\u0438\u043b\u044c Pocu ID.", o);
    console.error("market-api", m);
    return err(500, "INTERNAL_ERROR", "\u0412\u043d\u0443\u0442\u0440\u0435\u043d\u043d\u044f\u044f \u043e\u0448\u0438\u0431\u043a\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 Pocu Market.", o);
  }
});
