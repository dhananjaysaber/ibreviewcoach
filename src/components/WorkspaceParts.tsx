import type { MarkMap } from '../lib/markMap';
import { STRAND_NAMES } from '../lib/strandSheet';
import type { useMarkMap } from '../lib/useMarkMap';
import './workspace.css';

export type MM = ReturnType<typeof useMarkMap>;
export const CRIT_NAMES: Record<string, string> = { RD: 'Research design', DA: 'Data analysis', CO: 'Conclusion', EV: 'Evaluation' };

export function WsHero({ map, teacher }: { map: MarkMap; teacher?: boolean }) {
  const over = map.word_count.over_by;
  const pct = Math.min(100, Math.round((100 * map.word_count.counted) / map.word_count.limit));
  return (
    <div className="w-card w-hero">
      <div><div className="w-mono">{teacher ? 'Recommended mark' : 'Your mark'}</div><div className="w-total">{map.mark}<small> / {map.maximum}</small></div></div>
      <div className="w-tiles">
        {map.criteria.map((c) => (
          <div className="w-tile" key={c.code}><span className="w-mono">{c.code}</span><b>{c.mark}</b><small className="n"> / {c.max}</small><span style={{ fontSize: '.78rem', color: 'var(--w-muted)' }}>{CRIT_NAMES[c.code] ?? c.criterion}</span></div>
        ))}
      </div>
      <div style={{ minWidth: 190 }}>
        <div className="w-mono">Word count</div>
        <b>{map.word_count.counted.toLocaleString()}</b> of {map.word_count.limit.toLocaleString()}
        <div className={'w-meter' + (over > 0 ? ' over' : '')}><div style={{ width: pct + '%' }} /></div>
        <span className="w-cost">{over > 0 ? `${over} words over the limit` : 'Within the limit'}</span>
      </div>
    </div>
  );
}

/** Shown before the IA has been marked. Marking is only started when the person presses the button. */
export function MarkGate({ mm, teacher }: { mm: MM; teacher?: boolean }) {
  return (
    <section className="ws">
      <div className="w-card w-sec">
        <h2>{teacher ? 'Mark this IA' : 'See where you stand'}</h2>
        <p style={{ maxWidth: 640 }}>The IA is marked once against the IB SEHS criteria, strand by strand, using only what the report shows. One saved marking then feeds the fix plan, the annotated copy and the teacher copy, so they always agree.</p>
        {mm.ready
          ? <button className="w-btn cobalt" type="button" onClick={() => void mm.generate()} disabled={!!mm.busy}>{mm.busy === 'marking' ? 'Marking the IA… about a minute' : mm.busy === 'plan' ? 'Building the fix plan… about a minute' : 'Mark my IA and build my fix plan'}</button>
          : <p className="w-note">{mm.checked ? 'The marking service is not available yet. Try again shortly.' : 'Loading the saved marks…'}</p>}
        {mm.error && <p role="alert" className="w-error">{mm.error}</p>}
      </div>
    </section>
  );
}

/** The student's cut list. Shows only a list that already exists, so it never starts a new marking call. */
function StudentCutList({ map, t }: { map: MarkMap; t: NonNullable<MarkMap['trim']> }) {
  const { counted, limit, over_by } = map.word_count;
  const after = Math.max(0, counted - t.total_saved);
  const safe = t.items.filter((it) => !(it.serves && it.serves.length));
  const careful = t.items.filter((it) => it.serves && it.serves.length);
  const card = (it: (typeof t.items)[number]) => {
    const n = t.items.indexOf(it) + 1;
    const target = it.words - it.words_saved;
    return (
      <div className={'w-cut' + (it.action === 'remove' ? ' del' : '')} key={it.block_index}>
        <div className="w-cut-n">{n}</div>
        <div className="w-cut-body">
          <div className="w-cut-top">
            <span className="w-cut-badge">{it.action === 'remove' ? 'Delete' : 'Shorten'}</span>
            <span className="w-cost">{it.section ?? 'Report'}{it.page ? ` · page ${it.page}` : ''}</span>
          </div>
          <div className="w-cut-find"><span className="w-mono">Find it: starts with</span><q>{it.preview}</q></div>
          <p className="w-cut-do">{it.action === 'remove' ? `Delete this paragraph (${it.words} words).` : (target < 15 ? `Cut it from ${it.words} words down to one short sentence.` : `Cut it from ${it.words} words to about ${target} words.`)} {it.why}.</p>
          {it.keep_point ? <p className="w-cut-keep"><b>Keep:</b> {it.keep_point}</p> : null}
          {it.serves && it.serves.length ? <p className="w-cost w-cut-serves">This text helps your marks for {it.serves.map((id) => STRAND_NAMES[id] ?? id).join(', ')}, so keep its main point.</p> : null}
        </div>
        <div className="w-cut-save"><b>−{it.words_saved}</b><span>words</span><span className="w-cost">report: {Math.max(0, counted - it.running_total).toLocaleString()}</span></div>
      </div>
    );
  };
  return (
    <div className="w-card w-tcard">
      <h2>Your word count fix</h2>
      <p className="w-cost" style={{ margin: '0 0 12px' }}>Tables, graphs, references and appendices are not counted. Work down the list from step 1. Each step shows how many words you save and how long your report will be after it.</p>
      <div className="w-cut-sum">
        <div><span className="w-mono">Now</span><b>{counted.toLocaleString()}</b><small>words</small></div>
        <div className="w-cut-arrow">→</div>
        <div><span className="w-mono">After the fixes</span><b style={{ color: after <= limit ? 'var(--w-green)' : 'var(--w-red)' }}>{after.toLocaleString()}</b><small>words</small></div>
        <div><span className="w-mono">Limit</span><b>{limit.toLocaleString()}</b><small>words</small></div>
      </div>
      <p className="w-cut-lead">{t.enough ? <>You are <b>{over_by} words over</b>. Doing every step saves {t.total_saved} words, which gets you under the limit. That is {t.items.length} steps.</> : <>You are <b>{over_by} words over</b>. These steps save {t.total_saved} of the {t.over_by} words you need to cut.</>}</p>
      {safe.length > 0 && <><h3 className="w-cut-h">Cut these first <span className="w-cost">They earn no marks, so cutting them is safe</span></h3>{safe.map(card)}</>}
      {careful.length > 0 && <><h3 className="w-cut-h">Then tighten these <span className="w-cost">They earn marks, so shorten them and keep the key point</span></h3>{careful.map(card)}</>}
      <p className="w-cost" style={{ margin: '10px 0 0' }}>Text that is the only evidence for a strand is shortened, never deleted.</p>
    </div>
  );
}

/** The student's "Word count fix" tab. It shows a cut list the teacher has already prepared and never starts a new marking call. */
export function WordCountFixTab({ mm }: { mm: MM }) {
  const map = mm.map;
  if (!map) return <section className="ws"><p className="w-note">{mm.checked ? 'There is no saved marking for this report yet.' : 'Loading…'}</p></section>;
  if (map.word_count.over_by <= 0) return <section className="ws"><p className="w-note">Your report is within the word limit ({map.word_count.counted.toLocaleString()} of {map.word_count.limit.toLocaleString()} counted words). There is nothing to cut.</p></section>;
  if (!map.trim || map.trim.items.length === 0) return <section className="ws"><p className="w-note">Your report is {map.word_count.over_by} words over the limit. The cut list has not been prepared for this report yet.</p></section>;
  return <section className="ws" aria-label="Word count fix"><StudentCutList map={map} t={map.trim} /></section>;
}
