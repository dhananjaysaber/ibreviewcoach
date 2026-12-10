import { useEffect, useState } from 'react';
import { Check, ChevronRight, FileText, Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

export type ModerationAvailability = {
  paused: boolean;
  resume_date: string | null;
  daily_limit: number;
  taken_today: number;
  slots_full: boolean;
  next_opening: string | null;
  turnaround_hours: number;
};

export const MODERATED_LABEL = 'Marked and approved by an IB moderator with 20+ years of teaching experience';

export function formatReadyBy(value: string | null | undefined): string {
  if (!value) return 'within 24 hours';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'within 24 hours';
  return d.toLocaleString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

function formatDay(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export function useModerationAvailability(): ModerationAvailability | null {
  const [value, setValue] = useState<ModerationAvailability | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase.rpc('get_moderation_availability').then(({ data, error }) => {
      if (alive && !error && data && typeof data === 'object') setValue(data as ModerationAvailability);
    });
    return () => { alive = false; };
  }, []);
  return value;
}

const box: React.CSSProperties = {
  border: '1px solid #e3dccb', background: '#fbf8ef', borderRadius: 14,
  padding: '14px 16px', margin: '14px 0', lineHeight: 1.5,
};

/** Shown on the upload page. Says plainly when paid reviews are paused or today's slots are full. */
export function ModerationAvailabilityNotice({ audience = 'paid' }: { audience?: 'paid' | 'free' }) {
  const a = useModerationAvailability();
  if (!a || audience === 'free') return null;
  if (a.paused) {
    return (
      <div style={box} role="status">
        <strong>Moderator reviews are paused for now.</strong>
        <div>
          {a.resume_date
            ? `New paid reviews reopen on ${formatDay(a.resume_date)}. Your credits stay valid and nothing is used until your report is published.`
            : 'New paid reviews will reopen soon. Your credits stay valid and nothing is used until your report is published.'}
        </div>
      </div>
    );
  }
  if (a.slots_full) {
    return (
      <div style={box} role="status">
        <strong>Today’s moderator slots are full.</strong>
        <div>
          Reviews uploaded now are queued for the next opening
          {a.next_opening ? ` (${formatDay(a.next_opening)})` : ''}. Your report is ready within 24 hours of that.
        </div>
      </div>
    );
  }
  return null;
}

export function WaitingForModerator({
  dueAt, filename, onReset, onOpenReports,
}: {
  dueAt: string | null | undefined;
  filename?: string | null;
  onReset: () => void;
  onOpenReports: () => void;
}) {
  return (
    <main className="processing-main">
      <section className="processing-card">
        <div className="processing-heading">
          <div>
            <span className="processing-eyebrow">With your moderator</span>
            <h1>Your report is being marked and approved</h1>
            <p>
              An IB moderator with 20+ years of teaching experience is reviewing and marking your report before it is released to you.
              It will be ready by <strong>{formatReadyBy(dueAt)}</strong>. You do not need to keep this page open.
            </p>
          </div>
        </div>
        {filename && <div className="processing-file"><div><strong>{filename}</strong></div></div>}
        <p style={{ marginTop: 12 }}>
          Your credit is only used when your report is published. If anything goes wrong on our side, you keep your credit.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <button type="button" className="primary-button" onClick={onOpenReports}>Go to My IA Reports</button>
          <button type="button" className="secondary-button" onClick={onReset}>Back</button>
        </div>
      </section>
    </main>
  );
}

export type PendingRow = {
  submission_id: string;
  original_filename: string | null;
  subject: string | null;
  held_at: string | null;
  due_at: string | null;
  uploaded_at?: string | null;
};

/** Reports that are with the moderator, for the signed-in student. */
export function usePendingModeratorReviews(): PendingRow[] {
  const [rows, setRows] = useState<PendingRow[]>([]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data, error } = await supabase.rpc('get_my_pending_moderator_reviews');
      if (!alive || error || !Array.isArray(data)) return;
      const base = data as PendingRow[];
      setRows(base);
      if (base.length === 0) return;
      // The upload date is read from the student's own submissions; the card works without it.
      const { data: dates } = await supabase
        .from('ia_submissions')
        .select('id, uploaded_at')
        .in('id', base.map((r) => r.submission_id));
      if (!alive || !Array.isArray(dates)) return;
      const byId = new Map(dates.map((d) => [d.id as string, (d.uploaded_at as string | null) ?? null]));
      setRows(base.map((r) => ({ ...r, uploaded_at: byId.get(r.submission_id) ?? null })));
    })();
    return () => { alive = false; };
  }, []);
  return rows;
}

function formatUploadedOn(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Calm, premium notice for My IA Reports: a report with the moderator is not lost. */
export function ModeratorPendingCard({ rows }: { rows: PendingRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="premium-pending-list" role="status">
      {rows.map((r) => {
        const uploaded = formatUploadedOn(r.uploaded_at);
        return (
          <article className="premium-pending-moderator" key={r.submission_id}>
            <div className="premium-pending-head">
              <span className="premium-pending-tile"><FileText aria-hidden="true" /></span>
              <div className="premium-pending-title">
                <em><ShieldCheck aria-hidden="true" /> With our moderator</em>
                <h3>Your IA has been uploaded and sent to our moderator</h3>
                <p className="premium-pending-file">
                  <strong>{r.original_filename ?? 'Your IA'}</strong>
                  {uploaded && <span>Uploaded {uploaded}</span>}
                </p>
              </div>
              <div className="premium-pending-ready">
                <small>Ready by</small>
                <strong>{formatReadyBy(r.due_at)}</strong>
              </div>
            </div>

            <ol className="premium-pending-steps" aria-label="What happens next">
              <li className="is-done">
                <span><Check aria-hidden="true" /></span>
                <div><strong>Uploaded</strong><small>Your IA has reached us safely</small></div>
              </li>
              <li className="is-current">
                <span>2</span>
                <div><strong>Marked by our IB moderator</strong><small>20+ years of teaching experience</small></div>
              </li>
              <li>
                <span><Mail aria-hidden="true" /></span>
                <div><strong>Report ready</strong><small>It appears here and we email you</small></div>
              </li>
            </ol>

            <p className="premium-pending-note">
              You do not need to do anything or keep this page open. Your review credit is held for
              you and is only used when your report is released.
            </p>
          </article>
        );
      })}
    </div>
  );
}

/** True when this report was released by the moderator (paid reports). */
export function useIsModerated(submissionId: string | null | undefined): boolean {
  const [moderated, setModerated] = useState(false);
  useEffect(() => {
    setModerated(false);
    if (!submissionId) return;
    let alive = true;
    void supabase
      .from('ia_submissions')
      .select('moderation_status')
      .eq('id', submissionId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive && data?.moderation_status === 'published') setModerated(true);
      });
    return () => { alive = false; };
  }, [submissionId]);
  return moderated;
}

export function ModeratedBadge() {
  return (
    <div style={box} role="note">
      <strong>{MODERATED_LABEL}</strong>
      <div>The marks and comments below were reviewed and approved before release.</div>
    </div>
  );
}

/** Compact "with our moderator" row for the dashboard's Recent activity. Opens My IA Reports. */
export function ModeratorPendingRow({ row, onOpen }: { row: PendingRow; onOpen: () => void }) {
  const uploaded = formatUploadedOn(row.uploaded_at);
  return (
    <button type="button" className="student-dashboard-pending-row" onClick={onOpen}>
      <span className="student-dashboard-report-icon"><FileText aria-hidden="true" /></span>
      <span className="student-dashboard-pending-copy">
        <em><ShieldCheck aria-hidden="true" /> With our moderator</em>
        <strong>{row.original_filename ?? 'Your IA'}</strong>
        <span>{uploaded ? `Uploaded ${uploaded} · ` : ''}Sent to our IB moderator</span>
        <span className="student-dashboard-pending-steps">
          <span className="is-done"><Check aria-hidden="true" /> Uploaded</span>
          <i aria-hidden="true" />
          <span className="is-current">Being marked</span>
          <i aria-hidden="true" />
          <span>Report ready (we email you)</span>
        </span>
      </span>
      <span className="student-dashboard-pending-ready">
        <small>Ready by</small>
        <strong>{formatReadyBy(row.due_at)}</strong>
      </span>
      <span className="student-dashboard-pending-details">View details <ChevronRight aria-hidden="true" /></span>
    </button>
  );
}
