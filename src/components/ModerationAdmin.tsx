import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { loadAppSettings, saveAppSetting } from '../lib/rightClick';
import { ModeratedAdminReport } from './ModeratedAdminReport';
import { useMarkMap } from '../lib/useMarkMap';
import { StudentWorkspace, ProgressView } from './StudentWorkspace';
import { AnnotatedCopy } from './AnnotatedCopy';
import { WordCountFixTab } from './WorkspaceParts';

type QueueRow = {
  submission_id: string;
  student_email: string | null;
  subject: string | null;
  original_filename: string | null;
  word_count: number | null;
  held_at: string | null;
  due_at: string | null;
  hours_waiting: number | null;
  is_overdue: boolean;
  is_due_soon: boolean;
  moderation_status: 'awaiting' | 'published' | 'none';
  published_at: string | null;
  total_count?: number;
};

type Criterion = {
  criterion: string;
  criterion_name?: string;
  criterion_max_marks?: number;
  indicative_mark_range?: [number, number];
  indicative_band?: string;
  why_this_range?: string;
};

type Finding = {
  id: string;
  criterion_code: string;
  finding_index: number;
  priority?: string | null;
  section_title?: string | null;
  evidence_excerpt?: string | null;
  rubric_requirement?: string | null;
  issue: string | null;
  specific_action: string | null;
  why: string | null;
};

type ReviewPayload = {
  submission: {
    id: string; student_email: string | null; subject: string | null; original_filename: string | null;
    word_count: number | null; moderation_status: string; due_at: string | null; held_at: string | null;
  };
  criteria: Criterion[];
  findings: Finding[];
  extracted_text: string | null;
};

type Availability = { paused: boolean; daily_limit: number; taken_today: number };

function when(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function dueLabel(r: Pick<QueueRow, 'due_at' | 'moderation_status' | 'published_at'>): string {
  if (r.moderation_status === 'published') return `Published ${when(r.published_at)}`;
  if (!r.due_at) return 'No deadline';
  const diff = new Date(r.due_at).getTime() - Date.now();
  const hrs = Math.round(Math.abs(diff) / 3_600_000);
  const span = hrs >= 48 ? `${Math.round(hrs / 24)} days` : hrs >= 1 ? `${hrs}h` : 'under an hour';
  return diff < 0 ? `Overdue by ${span}` : `Due in ${span}`;
}

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="admin-switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="admin-switch-track" aria-hidden="true" />
    </label>
  );
}

const PAGE = 50;
type Filter = 'waiting' | 'published' | 'all';

export function ModerationAdmin() {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [filter, setFilter] = useState<Filter>('waiting');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [counts, setCounts] = useState<QueueRow[]>([]);
  const [note, setNote] = useState('');
  const gen = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(t); }, [search]);

  const load = useCallback(async (offset = 0) => {
    const mine = ++gen.current;
    if (offset === 0) setLoading(true); else setMore(true);
    const { data, error } = await supabase.rpc('admin_list_moderated_reports', { p_status: filter, p_search: query, p_limit: PAGE, p_offset: offset });
    if (mine !== gen.current) return; // a newer search or filter replaced this request
    if (error) setNote('The reports could not be loaded.');
    else {
      const list = (data ?? []) as QueueRow[];
      setRows((prev) => (offset === 0 ? list : [...prev, ...list]));
      setTotal(Number(list[0]?.total_count ?? (offset === 0 ? 0 : total)));
    }
    setLoading(false); setMore(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, query]);

  const loadCounts = useCallback(async () => {
    const { data } = await supabase.rpc('admin_list_moderated_reports', { p_status: 'waiting', p_search: '', p_limit: 200, p_offset: 0 });
    setCounts((data ?? []) as QueueRow[]);
  }, []);

  useEffect(() => { void load(0); }, [load]);
  useEffect(() => { void loadCounts(); }, [loadCounts]);

  function openRow(r: QueueRow) {
    setNote('');
    setSheet(r.moderation_status !== 'published');
    setOpenId(r.submission_id);
  }

  if (openId) {
    const close = () => { setOpenId(null); setSheet(false); void load(0); void loadCounts(); };
    return (
      <div className="admin-tab-content">
        {sheet ? (
          <ModerationReviewEditor submissionId={openId} onClose={close} onDone={(msg) => setNote(msg)} />
        ) : (
          <ModeratedAdminReport submissionId={openId} onBack={close} onOpenSheet={() => setSheet(true)} />
        )}
      </div>
    );
  }

  const waiting = counts;
  const overdue = waiting.filter((r) => r.is_overdue).length;
  const soon = waiting.filter((r) => r.is_due_soon).length;

  return (
    <div className="admin-tab-content">
      {note && <div className="mod-note" role="status">{note}</div>}
      <div className="mod-layout">
        <section className="admin-panel mod-queue">
          <div className="mod-queue-head">
            <div>
              <h3>Reports to review</h3>
              <p>Most urgent first. Each student is promised 24 hours.</p>
            </div>
            <div className="mod-seg" role="tablist" aria-label="Which reports to show">
              {(['waiting', 'published', 'all'] as Filter[]).map((f) => (
                <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                  {f === 'waiting' ? 'Waiting' : f === 'published' ? 'Published' : 'All'}
                </button>
              ))}
            </div>
          </div>
          <div className="mod-search">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student email or file name" aria-label="Search reports" />
            <span>{total.toLocaleString()} {total === 1 ? 'report' : 'reports'}</span>
          </div>

          <div className="mod-counts">
            <div><b>{waiting.length}</b><span>Waiting</span></div>
            <div className={overdue ? 'mod-bad' : ''}><b>{overdue}</b><span>Overdue</span></div>
            <div className={soon ? 'mod-warn' : ''}><b>{soon}</b><span>Due soon</span></div>
          </div>

          {loading ? (
            <p className="mod-empty">Loading…</p>
          ) : rows.length === 0 ? (
            <div className="mod-empty">
              <strong>{query ? 'No reports match' : filter === 'waiting' ? 'The queue is clear' : 'No reports yet'}</strong>
              <span>{query ? 'Try a different email or file name.' : 'New paid reports appear here as soon as the review is finished.'}</span>
            </div>
          ) : (
            <ul className="mod-list">
              {rows.map((r) => {
                const tone = r.moderation_status === 'published' ? 'done' : r.is_overdue ? 'bad' : r.is_due_soon ? 'warn' : 'ok';
                return (
                  <li key={r.submission_id} className={`mod-item mod-${tone}`}>
                    <div className="mod-item-main">
                      <strong>{r.original_filename ?? 'IA report'}</strong>
                      <span>
                        {r.student_email ?? 'Unknown student'}
                        {r.subject ? ` · ${r.subject}` : ''}
                        {r.word_count ? ` · ${r.word_count.toLocaleString()} words` : ''}
                      </span>
                    </div>
                    <span className={`mod-pill mod-pill-${tone}`}>{dueLabel(r)}</span>
                    <button type="button" className={r.moderation_status === 'published' ? 'admin-secondary-button' : 'admin-primary-button'} onClick={() => openRow(r)}>
                      {r.moderation_status === 'published' ? 'View' : 'Review'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length < total && (
            <button type="button" className="admin-secondary-button mod-more" disabled={more} onClick={() => void load(rows.length)}>
              {more ? 'Loading…' : `Load more (${total - rows.length} left)`}
            </button>
          )}
        </section>

        <ModerationControls />
      </div>
    </div>
  );
}

function ModerationControls() {
  const [paused, setPaused] = useState(false);
  const [resume, setResume] = useState('');
  const [limit, setLimit] = useState('10');
  const [avail, setAvail] = useState<Availability | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    const s = await loadAppSettings();
    setPaused(s.moderation_paused === true);
    setResume(typeof s.moderation_resume_date === 'string' ? s.moderation_resume_date : '');
    setLimit(String(typeof s.moderation_daily_limit === 'number' ? s.moderation_daily_limit : 10));
    const { data } = await supabase.rpc('get_moderation_availability');
    if (data && typeof data === 'object') setAvail(data as Availability);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function save() {
    setBusy(true); setMsg(null);
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 200) { setMsg({ ok: false, text: 'Daily limit must be a whole number from 1 to 200.' }); setBusy(false); return; }
    if (paused && resume && !/^\d{4}-\d{2}-\d{2}$/.test(resume)) { setMsg({ ok: false, text: 'Resume date is not valid.' }); setBusy(false); return; }
    const results = await Promise.all([
      saveAppSetting('moderation_paused', paused),
      saveAppSetting('moderation_resume_date', paused && resume ? resume : null),
      saveAppSetting('moderation_daily_limit', n),
    ]);
    setMsg(results.every(Boolean) ? { ok: true, text: 'Saved. The upload page updates straight away.' } : { ok: false, text: 'Something did not save. Try again.' });
    await refresh();
    setBusy(false);
  }

  const used = avail?.taken_today ?? 0;
  const cap = avail?.daily_limit ?? Number(limit) ?? 10;
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;

  return (
    <section className="admin-panel mod-avail">
      <h3>Availability</h3>
      <div className="mod-slots">
        <div className="mod-slots-num"><b>{avail ? used : '–'}</b><span>of {avail ? cap : '–'} slots used today</span></div>
        <div className="mod-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} className={pct >= 100 ? 'full' : ''} /></div>
        {avail?.paused && <span className="mod-pill mod-pill-warn">Paid reviews are paused</span>}
      </div>

      <div className="admin-setting mod-set">
        <div className="admin-setting-main">
          <div className="admin-setting-text">
            <strong>Pause new paid reviews</strong>
            <span>Students see a message and can still upload; their reports start when you reopen.</span>
          </div>
          <div className="admin-setting-control"><Switch label="Pause new paid reviews" checked={paused} onChange={setPaused} /></div>
        </div>
        {paused && (
          <label className="mod-field">
            <span>Reopens on</span>
            <input type="date" value={resume} onChange={(e) => setResume(e.target.value)} />
            <small>Shown to students. The pause ends by itself on this date.</small>
          </label>
        )}
      </div>

      <label className="mod-field mod-limit">
        <span>Reports taken per day</span>
        <input type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(e.target.value)} />
      </label>

      <div className="mod-save">
        <button type="button" className="admin-primary-button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {msg && <span className={msg.ok ? 'mod-msg-ok' : 'mod-msg-bad'}>{msg.text}</span>}
      </div>
    </section>
  );
}

const LEVEL_TEXT: Record<string, string> = { '0': 'Level 0', '1-2': 'Level 1-2', '3-4': 'Level 3-4', '5-6': 'Level 5-6' };
type StudentTab = 'marks' | 'anncopy' | 'progress' | 'wordfix';
const STUDENT_TABS: [StudentTab, string, string][] = [
  ['marks', 'Fix your IA', 'Section by section'],
  ['anncopy', 'Annotated copy', 'Comments beside your report'],
  ['progress', 'Progress', 'Fixes you have ticked'],
  ['wordfix', 'Word count fix', 'Cut list'],
];

/** The moderator's page for one held report: the new marking (strand by strand), adjustments, and the exact page the student will see. */
function ModerationReviewEditor({
  submissionId, onClose, onDone,
}: { submissionId: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [data, setData] = useState<ReviewPayload | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'marking' | 'student'>('marking');
  const [tab, setTab] = useState<StudentTab>('marks');
  const [edits, setEdits] = useState<Record<string, { mark: string; why: string }>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [showText, setShowText] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState('');
  const mm = useMarkMap(submissionId, false, true);
  const map = mm.map;

  useEffect(() => {
    let alive = true;
    void supabase.rpc('admin_get_ia_review_for_moderation', { p_submission_id: submissionId }).then(({ data: d, error: e }) => {
      if (!alive) return;
      if (e || !d) { setError('This report could not be opened.'); return; }
      setData(d as ReviewPayload);
    });
    return () => { alive = false; };
  }, [submissionId]);

  // Whenever the saved marking changes, the boxes show what is saved.
  useEffect(() => {
    if (!map) return;
    const e: typeof edits = {};
    for (const c of map.criteria) e[c.code] = { mark: String(c.mark), why: c.why_mark };
    setEdits(e);
  }, [map]);

  async function persist(): Promise<boolean> {
    if (!map) return false;
    const marks = map.criteria.map((c) => ({ code: c.code, mark: Number(edits[c.code]?.mark), why_mark: edits[c.code]?.why ?? c.why_mark }));
    if (marks.some((m, i) => !Number.isInteger(m.mark) || m.mark < 0 || m.mark > map.criteria[i].max)) {
      setError('Each criterion mark must be a whole number from 0 to 6.'); return false;
    }
    const changed = marks.filter((m, i) => m.mark !== map.criteria[i].mark || m.why_mark !== map.criteria[i].why_mark);
    if (!changed.length) return true;
    const ok = await mm.adjust(changed);
    if (!ok) { setError('The changes could not be saved. Please try again.'); return false; }
    return true;
  }

  async function onSave() {
    setBusy(true); setError(''); setSaved('');
    if (await persist()) setSaved('Changes saved. The student view now shows them.');
    setBusy(false);
  }

  async function onPublish() {
    if (!data || !map) return;
    setConfirming(false);
    setBusy(true); setError(''); setSaved('');
    if (!(await persist())) { setBusy(false); return; }
    const { error: e } = await supabase.rpc('admin_publish_ia_review', { p_submission_id: submissionId });
    if (e) { setError(e.message || 'Could not publish.'); setBusy(false); return; }
    let text = 'Published. The student can now see the report.';
    try {
      const { data: res } = await supabase.functions.invoke('moderation-notify', { body: { submission_id: submissionId } });
      if (res?.sent) text += ' The student has been emailed.';
      else if (res?.reason === 'email_not_configured') text += ' No email was sent because email is not set up yet; let the student know yourself.';
      else text += ' The email could not be sent.';
    } catch {
      text += ' The email could not be sent.';
    }
    onDone(text);
    setBusy(false);
    onClose();
  }

  if (error && !data) return <section className="admin-panel"><p className="mod-msg-bad">{error}</p><button type="button" className="admin-secondary-button" onClick={onClose}>Back</button></section>;
  if (!data) return <section className="admin-panel"><p className="mod-empty">Loading…</p></section>;
  const awaiting = data.submission.moderation_status === 'awaiting';
  const marking = mm.busy === 'marking' || mm.busy === 'plan' || mm.busy === 'annotate';
  const stepText = mm.busy === 'marking' ? 'Step 1 of 3: marking the IA strand by strand (about a minute)…' : mm.busy === 'plan' ? 'Step 2 of 3: writing the fix plan and the cut list (about a minute)…' : mm.busy === 'annotate' ? 'Step 3 of 3: preparing the annotated copy…' : '';
  const needsAnnotated = !!map && !Object.values(map.annotations ?? {}).some(Array.isArray);

  return (
    <div className="mod-editor">
      <header className="mod-editor-head">
        <button type="button" className="admin-secondary-button" onClick={onClose}>← Back to queue</button>
        <div className="mod-editor-title">
          <h3>{data.submission.original_filename ?? 'IA report'}</h3>
          <p>
            {data.submission.student_email}
            {data.submission.subject ? ` · ${data.submission.subject}` : ''}
            {data.submission.word_count ? ` · ${data.submission.word_count.toLocaleString()} words` : ''}
          </p>
        </div>
        <div className="mod-editor-total">
          <b>{map ? `${map.mark}/${map.maximum}` : '–'}</b>
          <span>{map ? 'one mark per criterion' : 'not marked yet'}</span>
        </div>
      </header>

      {!awaiting && <div className="mod-note">This report is already published and can no longer be edited.</div>}
      {error && <div className="mod-note mod-note-bad" role="alert">{error}</div>}
      {mm.error && <div className="mod-note mod-note-bad" role="alert">{mm.error}</div>}
      {saved && <div className="mod-note" role="status">{saved}</div>}

      <div className="mod-seg" role="tablist" aria-label="Moderator view">
        <button type="button" role="tab" aria-selected={view === 'marking'} className={view === 'marking' ? 'on' : ''} onClick={() => setView('marking')}>Marking and changes</button>
        <button type="button" role="tab" aria-selected={view === 'student'} className={view === 'student' ? 'on' : ''} onClick={() => setView('student')}>Student view</button>
      </div>

      {!map && (
        <section className="admin-panel">
          <h3>{mm.checked ? 'Run the new marking' : 'Loading…'}</h3>
          <p>The IA is marked once against the IB SEHS strand sheet and the moderator template. This gives one whole-number mark for each criterion, the fix plan, the cut list and the annotated copy. It takes about three minutes and uses no student credit.</p>
          {mm.checked && (
            <button type="button" className="admin-primary-button" disabled={marking || !awaiting} onClick={() => void mm.generate()}>
              {marking ? 'Working…' : 'Run the new marking'}
            </button>
          )}
          {stepText && <p role="status">{stepText}</p>}
        </section>
      )}

      {map && needsAnnotated && awaiting && (
        <section className="admin-panel">
          <p>The annotated copy has not been prepared yet.</p>
          <button type="button" className="admin-secondary-button" disabled={marking} onClick={() => void mm.run('annotate')}>{mm.busy === 'annotate' ? 'Preparing…' : 'Prepare the annotated copy'}</button>
        </section>
      )}

      {map && view === 'marking' && (
        <>
          <div className="mod-crit-grid">
            {map.criteria.map((c) => (
              <section key={c.code} className="admin-panel mod-crit">
                <div className="mod-crit-head">
                  <h3>{c.criterion}</h3>
                  <span>out of {c.max}</span>
                </div>
                <div className="mod-marks">
                  <label><span>Mark</span><input inputMode="numeric" disabled={!awaiting} value={edits[c.code]?.mark ?? ''} onChange={(e) => setEdits({ ...edits, [c.code]: { ...edits[c.code], mark: e.target.value } })} /></label>
                  <span className="mod-pill mod-pill-ok">Marked as {c.mark}</span>
                </div>
                <ul className="mod-findings" style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
                  {c.strands.map((st) => (
                    <li key={st.id}><strong>{st.id} {st.name}</strong> · {LEVEL_TEXT[st.level] ?? st.level}</li>
                  ))}
                </ul>
                <label className="mod-field">
                  <span>Why this mark (shown to the teacher view only)</span>
                  <textarea disabled={!awaiting} rows={4} value={edits[c.code]?.why ?? ''} onChange={(e) => setEdits({ ...edits, [c.code]: { ...edits[c.code], why: e.target.value } })} />
                </label>
              </section>
            ))}
          </div>
          {(map.limits?.length ?? 0) > 0 && (
            <details className="admin-panel mod-text">
              <summary>What is holding the marks down ({map.limits?.length ?? 0})</summary>
              <ul>{(map.limits ?? []).map((l, i) => <li key={i}><strong>{l.strand ?? l.criterion}</strong>: {l.detail}</li>)}</ul>
            </details>
          )}
          <details className="admin-panel mod-text" open={showText} onToggle={(e) => setShowText((e.target as HTMLDetailsElement).open)}>
            <summary>The student’s text</summary>
            <pre>{data.extracted_text ?? ''}</pre>
          </details>
        </>
      )}

      {map && view === 'student' && (
        <section className="admin-panel" aria-label="What the student will see">
          <p className="mod-empty" style={{ textAlign: 'left' }}>This is exactly what the student will see. Ticks here are for preview only.</p>
          <nav className="review-tabbar" aria-label="IA review sections">
            <div className="review-tabgroup" role="tablist" aria-label="Student report tabs">
              <span className="review-tabgroup-label">For the student</span>
              {STUDENT_TABS.map(([id, label, hint]) => (
                <button key={id} className={`review-tab ${tab === id ? 'review-tab-active' : ''}`} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                  <span><strong>{label}</strong><small>{hint}</small></span>
                </button>
              ))}
            </div>
          </nav>
          {tab === 'marks' && <StudentWorkspace mm={mm} submissionId={submissionId} isFreePreview={false} ticks={ticks} setTick={(k, v) => setTicks((t) => ({ ...t, [k]: v }))} />}
          {tab === 'anncopy' && <AnnotatedCopy mm={mm} />}
          {tab === 'progress' && <ProgressView mm={mm} ticks={ticks} />}
          {tab === 'wordfix' && <WordCountFixTab mm={mm} />}
        </section>
      )}

      {awaiting && map && (
        <div className="mod-actionbar">
          {confirming ? (
            <>
              <span><strong>Publish this report now?</strong> The student’s credit is used and they are emailed. This cannot be undone.</span>
              <button type="button" className="admin-secondary-button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="admin-primary-button" disabled={busy} onClick={() => void onPublish()}>Yes, publish</button>
            </>
          ) : (
            <>
              <span>Publishing uses the student’s credit and emails them.</span>
              <button type="button" className="admin-secondary-button" disabled={busy} onClick={() => void onSave()}>{busy ? 'Working…' : 'Save changes'}</button>
              <button type="button" className="admin-primary-button" disabled={busy || marking} onClick={() => setConfirming(true)}>Save and publish</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
