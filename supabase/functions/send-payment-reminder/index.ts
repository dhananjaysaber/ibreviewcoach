// supabase/functions/send-payment-reminder/index.ts  (verify_jwt = true)
//
// Admin only. Sends one warm "your review is waiting, please try your payment again" email to the student
// of an unpaid order, from support@ibiareview.com (Resend). Lists the student's recent unpaid attempts.
// Input: { order_id: uuid, force?: boolean, preview?: boolean }. With preview the email is built and returned, never sent. The signed-in user must pass is_ia_admin().
// Safety: refuses paid orders, refuses a student who has since paid for the same plan, and refuses a second
// reminder within 12 hours unless force is true. Records reminder_sent_at / reminder_count on the order.
// Secrets: RESEND_API_KEY (required), SITE_URL (optional). The sender is always support@ibiareview.com.
import { createClient } from "npm:@supabase/supabase-js@2";

const COOLDOWN_HOURS = 12;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "content-type": "application/json",
};
const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers: cors });
const isUuid = (s: unknown): s is string =>
  typeof s === "string" && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(s);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply(500, { error: "Server configuration missing" });
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return reply(401, { error: "Sign-in required" });
  const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user) return reply(401, { error: "Invalid session" });
  const { data: isAdmin, error: adminErr } = await caller.rpc("is_ia_admin");
  if (adminErr || isAdmin !== true) return reply(403, { error: "Administrator access is required" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: "Invalid JSON" }); }
  if (!isUuid(body.order_id)) return reply(400, { error: "order_id required" });
  const force = body.force === true;
  const preview = body.preview === true;

  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey && !preview) return reply(503, { error: "Email is not set up yet (RESEND_API_KEY is missing)." });

  const db = createClient(url, service, { auth: { persistSession: false } });
  const { data: order } = await db.from("ia_payment_orders")
    .select("id,student_id,pack_code,currency,amount,credits_to_grant,status,created_at,metadata").eq("id", body.order_id).maybeSingle();
  if (!order) return reply(404, { error: "Order not found" });
  if (order.status === "paid" || order.status === "refunded") return reply(409, { error: "This order is already paid, so no reminder is needed." });

  // The student may have paid for the same plan in a later attempt.
  const { data: laterPaid } = await db.from("ia_payment_orders").select("id").eq("student_id", order.student_id)
    .eq("pack_code", order.pack_code).eq("status", "paid").gte("created_at", order.created_at).limit(1);
  if (laterPaid?.length) return reply(409, { error: "This student has already paid for this plan since this attempt." });

  const meta = (order.metadata ?? {}) as Record<string, unknown>;
  const lastSent = typeof meta.reminder_sent_at === "string" ? Date.parse(meta.reminder_sent_at) : NaN;
  if (!force && !preview && Number.isFinite(lastSent) && Date.now() - lastSent < COOLDOWN_HOURS * 3600 * 1000) {
    return reply(429, { error: `A reminder was already sent at ${new Date(lastSent).toISOString()}. Send again only if you are sure.`, already_sent_at: new Date(lastSent).toISOString() });
  }

  const { data: u } = await db.auth.admin.getUserById(order.student_id as string);
  const to = u?.user?.email;
  if (!to) return reply(409, { error: "This student has no email address on file." });
  const rawName = String(u?.user?.user_metadata?.full_name ?? u?.user?.user_metadata?.name ?? "").trim();
  const firstName = rawName && rawName.toLowerCase() !== "student" ? rawName.split(/\s+/)[0] : "there";

  const { data: pack } = await db.from("ia_credit_packs").select("display_name,review_credits").eq("pack_code", order.pack_code).maybeSingle();
  const planName = String(pack?.display_name ?? "IA review");
  const credits = Number(pack?.review_credits ?? order.credits_to_grant ?? 1);
  const creditsText = `${credits} review credit${credits === 1 ? "" : "s"}`;
  const amount = formatMoney(Number(order.amount), String(order.currency ?? "INR"));

  // Activity log: this student's unpaid attempts for this plan in the last 30 days, oldest first.
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const { data: attempts } = await db.from("ia_payment_orders").select("created_at,status").eq("student_id", order.student_id)
    .eq("pack_code", order.pack_code).neq("status", "paid").neq("status", "refunded").gte("created_at", since).order("created_at", { ascending: true }).limit(12);
  const log = (attempts?.length ? attempts : [{ created_at: order.created_at, status: order.status }]);

  const site = (Deno.env.get("SITE_URL") ?? "https://ibiareview.com").replace(/\/+$/, "");
  const from = "IB IA Review <support@ibiareview.com>"; // fixed, so it does not depend on EMAIL_FROM
  const subject = `Your ${planName} is waiting for you`;
  const html = reminderHtml({ site, firstName, planName, creditsText, amount, log });
  if (preview) return reply(200, { ok: true, preview: true, from, to, subject, html });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to, reply_to: "support@ibiareview.com",
      subject, html,
    }),
  });
  if (!res.ok) { console.error("send-payment-reminder: provider returned", res.status); return reply(502, { error: "The email could not be sent. Please try again." }); }

  const sentAt = new Date().toISOString();
  await db.from("ia_payment_orders").update({
    metadata: { ...meta, reminder_sent_at: sentAt, reminder_count: Number(meta.reminder_count ?? 0) + 1, reminder_sent_by: user.id },
  }).eq("id", order.id);
  return reply(200, { ok: true, sent_to: to, sent_at: sentAt, attempts: log.length });
});

function formatMoney(n: number, cur: string) {
  const sym = cur === "INR" ? "₹" : cur === "USD" ? "$" : cur + " ";
  return sym + n.toLocaleString(cur === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function ist(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

function reminderHtml(o: { site: string; firstName: string; planName: string; creditsText: string; amount: string; log: { created_at: string; status: string }[] }): string {
  const plan = esc(o.planName);
  const rows = o.log.map((a, i) => {
    const b = i === o.log.length - 1 ? "" : "border-bottom:1px solid #EEF0F3;";
    return `<tr><td style="padding:11px 16px;${b}font:400 14px Arial,Helvetica,sans-serif;color:#334155;">${esc(ist(a.created_at))} IST</td><td align="right" style="padding:11px 16px;${b}"><span style="display:inline-block;background:#FEF3C7;color:#92400E;border-radius:99px;padding:3px 10px;font:700 11px Arial,Helvetica,sans-serif;">Not completed</span></td></tr>`;
  }).join("");
  const step = (n: number, t: string, last = false) => `<tr><td style="width:30px;vertical-align:top;padding:0 0 ${last ? 0 : 12}px;"><div style="width:24px;height:24px;border-radius:50%;background:#0B1120;color:#F5B73B;text-align:center;font:700 13px/24px Arial,Helvetica,sans-serif;">${n}</div></td><td style="padding:0 0 ${last ? 0 : 12}px;font:400 15px/1.55 Arial,Helvetica,sans-serif;color:#334155;">${t}</td></tr>`;
  const line = (k: string, v: string) => `<tr><td style="font:400 13px Arial,Helvetica,sans-serif;color:#64748B;padding:5px 0;">${k}</td><td align="right" style="font:700 15px Arial,Helvetica,sans-serif;color:#0F172A;padding:5px 0;">${v}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>Your ${plan} is waiting</title></head>
<body style="margin:0;padding:0;background:#F4F1EA;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Your ${plan} is ready to begin the moment your payment completes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1EA;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:18px;overflow:hidden;">
<tr><td style="background:#0B1120;padding:26px 32px;">
 <table role="presentation" cellpadding="0" cellspacing="0"><tr>
  <td style="width:42px;vertical-align:middle;"><img src="${o.site}/email/logo-mark.png" width="42" height="42" alt="IB IA Review" style="display:block;border:0;border-radius:11px;"></td>
  <td style="padding-left:12px;font:700 20px Georgia,'Times New Roman',serif;color:#FFFFFF;">IB IA Review</td></tr></table>
 <div style="height:3px;width:56px;background:#F5B73B;border-radius:3px;margin-top:20px;"></div>
</td></tr>
<tr><td style="padding:34px 32px 6px;"><div style="font:600 12px Arial,Helvetica,sans-serif;letter-spacing:1.6px;text-transform:uppercase;color:#B45309;">Payment pending</div>
 <h1 style="margin:10px 0 0;font:700 28px/1.25 Georgia,'Times New Roman',serif;color:#0F172A;">Your review is waiting for you</h1></td></tr>
<tr><td style="padding:14px 32px 4px;font:400 16px/1.65 Arial,Helvetica,sans-serif;color:#334155;">Hi ${esc(o.firstName)},<br><br>
 Thank you for choosing IB IA Review. We can see you tried to start your <strong style="color:#0F172A;">${plan}</strong> a few times, and each time the payment did not go through. That is frustrating, and we are sorry. Your review is ready to begin the moment payment completes.</td></tr>
<tr><td style="padding:20px 32px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F1;border:1px solid #EADFC8;border-radius:14px;"><tr><td style="padding:14px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
 ${line("Plan", plan)}${line("Includes", esc(o.creditsText))}${line("Amount", esc(o.amount))}
 <tr><td style="font:400 13px Arial,Helvetica,sans-serif;color:#64748B;padding:5px 0;">Status</td><td align="right" style="padding:5px 0;"><span style="display:inline-block;background:#FEF3C7;color:#92400E;font:700 12px Arial,Helvetica,sans-serif;padding:5px 12px;border-radius:99px;">Pending, nothing charged by us</span></td></tr>
</table></td></tr></table></td></tr>
<tr><td style="padding:22px 32px 4px;"><div style="font:700 13px Arial,Helvetica,sans-serif;letter-spacing:1.2px;text-transform:uppercase;color:#64748B;margin-bottom:8px;">Your payment activity</div>
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E5E7EB;border-radius:12px;">${rows}</table></td></tr>
<tr><td style="padding:22px 32px 4px;"><div style="font:700 13px Arial,Helvetica,sans-serif;letter-spacing:1.2px;text-transform:uppercase;color:#64748B;margin-bottom:10px;">Three things that usually fix it</div>
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
 ${step(1, "Pay by <strong>card or net banking</strong> instead of a UPI app.")}
 ${step(2, "Prefer UPI? Try from a laptop and choose <strong>&quot;Enter UPI ID&quot;</strong> instead of &quot;Pay with an app&quot;.")}
 ${step(3, "Wait a few minutes and try again. Banks sometimes decline once and allow the next try.", true)}
 </table></td></tr>
<tr><td align="center" style="padding:28px 32px 8px;"><a href="${o.site}" style="display:inline-block;background:#F5B73B;color:#0B1120;font:700 16px Arial,Helvetica,sans-serif;text-decoration:none;padding:15px 34px;border-radius:12px;">Complete my payment</a>
 <div style="font:400 12px Arial,Helvetica,sans-serif;color:#94A3B8;margin-top:10px;">Sign in at ibiareview.com and choose New Review</div></td></tr>
<tr><td style="padding:14px 32px 6px;font:400 14px/1.6 Arial,Helvetica,sans-serif;color:#475569;">If your bank showed a debit for a failed attempt, it is normally returned within 2 to 3 working days. If it still does not work, reply to this email with a screenshot of the failed payment (it helps if it shows the payee name and reference number) and we will sort it out with you personally.</td></tr>
<tr><td style="padding:18px 32px 30px;font:400 15px/1.6 Arial,Helvetica,sans-serif;color:#334155;">Warm regards,<br><strong style="color:#0F172A;">Support Team | IB IA Review</strong></td></tr>
<tr><td style="background:#0B1120;padding:20px 32px;text-align:center;font:400 12px/1.6 Arial,Helvetica,sans-serif;color:#94A3B8;">IB IA Review &nbsp;&middot;&nbsp; Sports, Exercise and Health Science (SEHS)<br>You are receiving this because a payment was started on your account.</td></tr>
</table></td></tr></table></body></html>`;
}
