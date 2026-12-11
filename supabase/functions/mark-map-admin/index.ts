/**
 * ADMIN copy of mark-map. Lets a signed-in IA administrator (the moderator) run and adjust the new strand-based marking
 * for a student's report, so it can be reviewed before it is published. Same marking code as mark-map.
 * Extra action: 'adjust' = { marks: [{ code, mark, why_mark? }] } changes a criterion mark or its note and recalculates the total.
 * Strand-based mark map (mark-map-v2). Reads the stored IA text, writes only to ia_mark_maps.
 * POST { submission_id, action?: 'get' | 'generate' | 'plan' }
 *  generate = AI call 1: marks the IA against the 11-strand teacher sheet (whole-number mark per criterion).
 *  plan     = AI call 2: IA-specific, plain-language fix plan for every strand.
 * The Ideal IA template is never an input to a mark. Requires the signed-in owner with full review access.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ANNOTATE_SYSTEM, MARK_SYSTEM, PLAN_SYSTEM, TRIM_SYSTEM, WORD_LIMIT, assembleAnnotations, assembleCriterionPlan, appendixDigest, assembleMarking, assembleTrim, buildAnnotatePrompt, buildDocument, buildMarkPrompt, buildPlanPrompt, isCurrentMap, MARK_PARTS, mergeMarkParts, splitDocument, totals, wordGuide, wordLimits, type Block } from './logic.ts';

const VERSION = 'mark-map-v2';
const MODEL = 'claude-sonnet-4-6';
const MAX_DOC_CHARS = 110_000;
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'content-type': 'application/json',
};
const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers: cors });
const isUuid = (s: unknown): s is string =>
  typeof s === 'string' && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(s);

let deadline = 0;
async function callClaude(apiKey: string, system: string, user: string, maxTokens: number): Promise<Record<string, unknown> | null> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    signal: AbortSignal.timeout(Math.max(20_000, deadline - Date.now())),
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) throw new Error(`AI provider returned ${res.status}`);
  const data = await res.json();
  const text: string = (data?.content ?? []).map((c: { text?: string }) => c.text ?? '').join('');
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) { console.error('no JSON in model output', data?.stop_reason, text.slice(0, 200)); return null; }
  try { return JSON.parse(text.slice(a, b + 1)); } catch (e) {
    if (data?.stop_reason === 'max_tokens') {
      // Salvage a truncated list: keep every complete array item and close the JSON.
      const cut = text.lastIndexOf('},');
      if (cut > a) { try { return JSON.parse(text.slice(a, cut + 1) + ']}'); } catch { /* fall through */ } }
    } console.error('JSON parse failed', data?.stop_reason, data?.usage?.output_tokens, e instanceof Error ? e.message : e, text.slice(Math.max(0, text.length - 160))); return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST required' });
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return reply(500, { error: 'Supabase server configuration missing' });
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return reply(401, { error: 'Sign-in required' });
  const owner = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await owner.auth.getUser();
  if (authError || !user) return reply(401, { error: 'Invalid session' });
  const { data: isAdmin, error: adminErr } = await owner.rpc('is_ia_admin');
  if (adminErr || isAdmin !== true) return reply(403, { error: 'Administrator access is required' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: 'Invalid JSON' }); }
  const { submission_id } = body;
  const action = body.action === 'generate' ? 'generate' : body.action === 'plan' ? 'plan' : body.action === 'adjust' ? 'adjust' : body.action === 'recount' ? 'recount' : body.action === 'trim' ? 'trim' : body.action === 'annotate' ? 'annotate' : body.action === 'text' ? 'text' : 'get';
  if (!isUuid(submission_id)) return reply(400, { error: 'submission_id required' });

  const db = createClient(url, service, { auth: { persistSession: false } });
  const { data: submission } = await db.from('ia_submissions').select('id,student_id,deleted_at,content_purged_at').eq('id', submission_id).maybeSingle();
  if (!submission || submission.deleted_at) return reply(404, { error: 'Submission not found' });
  const studentId = submission.student_id as string;

  const { data: storedRow, error: stErr } = await db.from('ia_mark_maps').select('result,created_at').eq('submission_id', submission_id).eq('map_version', VERSION).maybeSingle();
  if (stErr) return reply(500, { error: 'The mark map schema has not been installed on this environment' });
  // A map saved under the old A/B/C/E strand identifiers cannot be read by the strand workspace. Treat it as not marked yet,
  // so the student marks again and the new result replaces it (upsert on the same version).
  const stored = storedRow && isCurrentMap(storedRow.result) ? storedRow : null;
  if (action === 'get') return reply(200, { map: stored?.result ?? null, created_at: stored?.created_at ?? null });
  if (action === 'adjust') {
    if (!stored?.result) return reply(409, { error: 'Mark the IA first.' });
    const prev = stored.result as Record<string, unknown> & { criteria: { code: string; max: number; mark: number; why_mark: string }[] };
    const marks = Array.isArray(body.marks) ? (body.marks as { code?: unknown; mark?: unknown; why_mark?: unknown }[]) : [];
    const criteria: typeof prev.criteria = [];
    for (const c of prev.criteria) {
      const m = marks.find((x) => x && x.code === c.code);
      if (!m) { criteria.push(c); continue; }
      const n = Number(m.mark);
      if (!Number.isInteger(n) || n < 0 || n > c.max) return reply(400, { error: `The mark for ${c.code} must be a whole number from 0 to ${c.max}.` });
      criteria.push({ ...c, mark: n, why_mark: typeof m.why_mark === 'string' ? m.why_mark.slice(0, 4000) : c.why_mark });
    }
    const next = { ...prev, criteria, ...totals(criteria as never), moderator_adjusted: true };
    const { error: adjErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: next, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
    if (adjErr) return reply(500, { error: 'Could not save the changes' });
    return reply(200, { map: next, created_at: new Date().toISOString() });
  }
  if (action === 'recount') {
    // Recount the words with the current table rules and clear the cut list so it can be made again. Marks are not changed.
    if (!stored?.result) return reply(409, { error: 'Mark the IA first.' });
    const { data: rr, error: rErr } = await db.from('ia_document_blocks').select('block_index,block_type,page_number,section_title,text').eq('submission_id', submission_id).order('block_index').limit(5000);
    if (rErr || !rr?.length) return reply(409, { error: 'The IA text is not available for this report.' });
    const sp = splitDocument(rr as Block[]);
    const prev = stored.result as Record<string, unknown> & { limits?: { kind: string }[] };
    const next = {
      ...prev, trim: null, over_word_limit: sp.overLimit,
      word_count: { counted: sp.totalCounted, limit: WORD_LIMIT, over_by: sp.overBy, cut_at: sp.cutAt, sections: sp.sections },
      limits: [...(prev.limits ?? []).filter((x) => x.kind !== 'words'), ...wordLimits(sp.sections)],
    };
    const { error: cErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: next, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
    if (cErr) return reply(500, { error: 'Could not save the new word count' });
    return reply(200, { map: next, created_at: new Date().toISOString() });
  }
  if (action === 'generate' && stored?.result) return reply(200, { map: stored.result, created_at: stored.created_at });
  if ((action === 'plan' || action === 'trim' || action === 'annotate') && !stored?.result) return reply(409, { error: 'Mark the IA first.' });
  if (action === 'trim' && (stored!.result as { trim?: unknown }).trim) return reply(200, { map: stored!.result, created_at: stored!.created_at });
  if (action === 'annotate' && Object.values((stored!.result as { annotations?: Record<string, unknown> }).annotations ?? {}).some(Array.isArray)) return reply(200, { map: stored!.result, created_at: stored!.created_at });
  if (action === 'plan' && (stored!.result as { plan?: unknown }).plan) return reply(200, { map: stored!.result, created_at: stored!.created_at });

  if (action === 'text') {
    // The report body for the annotated copy. No AI call; appendices are left out.
    if (submission.content_purged_at) return reply(409, { error: 'The IA text has expired.' });
    const { data: tr, error: tErr } = await db.from('ia_document_blocks').select('block_index,block_type,page_number,section_title,text').eq('submission_id', submission_id).order('block_index').limit(5000);
    if (tErr || !tr?.length) return reply(409, { error: 'The IA text is not available for this report.' });
    return reply(200, { blocks: splitDocument(tr as Block[]).body });
  }
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return reply(503, { error: 'AI provider key is not configured server-side' });
  if (submission.content_purged_at) return reply(409, { error: 'The IA text has expired, so it cannot be marked again.' });
  if (action === 'annotate') {
    deadline = Date.now() + 100_000;
    try {
      const raw = await callClaude(apiKey, ANNOTATE_SYSTEM, buildAnnotatePrompt(stored!.result as never), 9000);
      // Trim any over-long comment to 65 words so it is kept rather than dropped.
      if (raw && Array.isArray((raw as { comments?: unknown }).comments)) for (const c of (raw as { comments: Record<string, unknown>[] }).comments) { if (typeof c?.text === 'string') { const w = c.text.split(/\s+/); if (w.length > 65) c.text = w.slice(0, 65).join(' '); } }
      const annotations = assembleAnnotations(raw, stored!.result as never);
      if (!annotations) { console.error('annotate: unusable output', raw ? JSON.stringify(raw).slice(0, 400) : 'null'); return reply(502, { error: 'The annotated copy could not be prepared. Please try again.' }); }
      const next = { ...(stored!.result as Record<string, unknown>), annotations };
      const { error: aErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: next, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
      if (aErr) return reply(500, { error: 'Could not save the annotated copy' });
      return reply(200, { map: next, created_at: new Date().toISOString() });
    } catch (e) { return reply(502, { error: e instanceof Error ? e.message : 'Annotation failed' }); }
  }
  const { data: rows, error: bErr } = await db.from('ia_document_blocks').select('block_index,block_type,page_number,section_title,text').eq('submission_id', submission_id).order('block_index').limit(5000);
  if (bErr || !rows?.length) return reply(409, { error: 'The IA text is not available for this report.' });
  const split = splitDocument(rows as Block[]);
  const { text: doc, complete } = buildDocument(split.body, MAX_DOC_CHARS);

  try {
    if (action === 'generate') {
      let marking: ReturnType<typeof assembleMarking> = null;
      // A second pass only if some strand lost credit for lacking a verifiable quotation; keep the better of the two.
      const t0 = Date.now(); deadline = t0 + 125_000;
      const partCall = async (part: (typeof MARK_PARTS)[number]) => {
        for (let k = 0; k < 2; k++) {
          if (k > 0 && Date.now() - t0 > 70_000) break; // a retry must still fit inside the function time limit
          try { const r = await callClaude(apiKey, MARK_SYSTEM, buildMarkPrompt(doc, appendixDigest(split.appendix), split, part), 6500); if (r) return r; } catch (_e) { /* retry once */ }
        }
        return null;
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0 && Date.now() - t0 > 50_000) break; // a second full pass would risk the function limit
        const raw = mergeMarkParts(await Promise.all(MARK_PARTS.map(partCall)));
        const got = raw ? assembleMarking(raw, split.body) : null;
        if (got && (!marking || got.ungrounded_strands < marking.ungrounded_strands)) marking = got;
        if (marking && marking.ungrounded_strands === 0) break;
      }
      if (!marking) return reply(502, { error: 'The marking could not be completed. Please try again.' });
      const map = {
        version: VERSION, model: MODEL, source_complete: complete,
        word_count: { counted: split.totalCounted, limit: WORD_LIMIT, over_by: split.overBy, cut_at: split.cutAt, sections: split.sections },
        over_word_limit: split.overLimit, ...totals(marking.criteria), ...marking, limits: [...marking.limits, ...wordLimits(split.sections)], plan: null,
      };
      const { error: saveErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: map, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
      if (saveErr) return reply(500, { error: 'Could not save the mark map' });
      return reply(200, { map, created_at: new Date().toISOString() });
    }
    const map = stored!.result as Record<string, unknown> & { criteria: never };
    deadline = Date.now() + 125_000;
    const guide = split.overLimit ? wordGuide(split.sections, split.totalCounted) : '';
    const codes = ['RD', 'DA', 'CO', 'EV'];
    // Each criterion is its own short call, run in parallel, so the whole plan stays well inside the 150 s function limit.
    const planCall = async (code: string) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await callClaude(apiKey, PLAN_SYSTEM, buildPlanPrompt(map as never, doc, '', code), 6500);
          const got = assembleCriterionPlan(raw, code);
          if (got) return got;
        } catch (_e) { /* retry once */ }
      }
      return null;
    };
    const trimCall = async () => {
      if (!split.overLimit) return null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await callClaude(apiKey, TRIM_SYSTEM, buildPlanPrompt(map as never, doc, guide), 5000);
          const got = raw ? assembleTrim(raw, split.body, map as never, split.overBy) : null;
          if (got) return got;
          console.error('trim attempt produced no usable list', attempt, raw ? Object.keys(raw) : 'null');
        } catch (e) { console.error('trim attempt failed', attempt, e instanceof Error ? e.message : e); }
      }
      return null;
    };
    if (action === 'trim') {
      const got = await trimCall();
      if (!got) return reply(502, { error: 'The list of what to cut could not be completed. Please try again.' });
      const withTrim = { ...map, trim: got };
      const { error: tErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: withTrim, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
      if (tErr) return reply(500, { error: 'Could not save the list' });
      return reply(200, { map: withTrim, created_at: new Date().toISOString() });
    }
    const [parts, trim] = await Promise.all([Promise.all(codes.map(planCall)), trimCall()]);
    const plan = parts.every(Boolean) ? parts : null;
    if (!plan) return reply(502, { error: 'The fix plan could not be completed. Please try again.' });
    const next = { ...map, plan, trim };
    const { error: saveErr } = await db.from('ia_mark_maps').upsert({ submission_id, student_id: studentId, map_version: VERSION, result: next, model_id: MODEL }, { onConflict: 'submission_id,map_version' });
    if (saveErr) return reply(500, { error: 'Could not save the fix plan' });
    return reply(200, { map: next, created_at: new Date().toISOString() });
  } catch (e) {
    return reply(502, { error: e instanceof Error ? e.message : 'Mark map failed' });
  }
});
