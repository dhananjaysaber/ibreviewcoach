import { Fragment, useEffect, useMemo, useState } from 'react';
import { allStrands, asTableRows, hasAnnotations, levelClass, type MarkMap, type ReportBlock } from '../lib/markMap';
import { MarkGate, type MM } from './WorkspaceParts';
import { openAnnotatedEditor } from '../lib/annotatedEditor';
import './workspace.css';

const SMALL = new Set(['of', 'and', 'the', 'a', 'an', 'for', 'in', 'on', 'to', 'or', 'at', 'by']);
/** A real section heading is short, in capitals or Title Case, and has no digits or half-closed brackets.
 *  PDF tables often come through as bold-looking lines that are really pieces of table cells; those are shown as plain text. */
export function isRealHeading(b: { block_type?: string | null; text: string }): boolean {
  if (b.block_type !== 'heading' || b.text.length > 120) return false;
  const t = b.text.trim();
  if (/\d/.test(t) || /^(none|n\/a|yes|no)$/i.test(t)) return false;
  if ((t.match(/\(/g) ?? []).length !== (t.match(/\)/g) ?? []).length) return false;
  if (!/[a-z]/.test(t)) return (t.match(/[A-Z]/g) ?? []).length >= 3;
  const w = t.split(/\s+/);
  return w.length <= 12 && /^[A-Z]/.test(w[0]) && w.every((x) => /^[A-Z(]/.test(x) || SMALL.has(x));
}

type Comment = { code: string; level: string; text: string; kind: 'strand' | 'limit'; quote?: string };
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim();

/** Short comment for a strand: the prepared one if the teacher made it, otherwise the first sentence of the justification. */
function strandText(map: MarkMap, id: string, level: string, reason: string, i: number) {
  const a = map.annotations?.[id];
  return (Array.isArray(a) ? a[i] : '') || (i === 0 ? `${id} ${level}: ${firstSentence(reason)}` : '');
}

export function buildComments(map: MarkMap, blocks: ReportBlock[], mode: 'teacher' | 'student') {
  const at = new Map<number, Comment[]>();
  const unplaced: Comment[] = [];
  const put = (idx: number | undefined, c: Comment) => {
    if (idx === undefined || !blocks.some((b) => b.block_index === idx)) { unplaced.push(c); return; }
    at.set(idx, [...(at.get(idx) ?? []), c]);
  };
  for (const s of allStrands(map)) {
    const prepared = hasAnnotations(map);
    const slots = prepared ? Math.max(1, Math.min(3, s.evidence.length)) : 1;
    for (let i = 0; i < slots; i++) {
      const base = strandText(map, s.id, s.level, s.reason, i);
      if (!base) continue;
      const fix = mode === 'student' && i === 0 && s.level !== '5-6' && s.missing ? ` To move up: ${s.missing}` : '';
      put(s.evidence[i]?.block_index, { code: s.id, level: s.level, text: base + fix, kind: 'strand', quote: s.evidence[i]?.quote });
    }
  }
  for (const l of map.limits ?? []) {
    if (!['inconsistency', 'inconsistency_minor'].includes(l.kind)) continue;
    const raws = [...l.detail.matchAll(/"([^"]{12,})"/g)].map((m) => m[1]);
    const code = l.strand ?? l.criterion;
    raws.slice(0, 2).forEach((raw) => {
      const q = norm(raw);
      const b = blocks.find((x) => norm(x.text).includes(q.slice(0, 60)));
      put(b?.block_index, { code, level: l.kind === 'inconsistency' ? '3-4' : '5-6', kind: 'limit', quote: raw, text: `${code}: value differs from another place in the report.` + (mode === 'student' ? ` ${l.action}` : '') });
    });
  }
  return { at, unplaced };
}

function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const q = quotes.find((x) => x.length > 12 && text.includes(x));
  if (!q) return <>{text}</>;
  const i = text.indexOf(q);
  return <>{text.slice(0, i)}<mark>{q}</mark>{text.slice(i + q.length)}</>;
}


/** A data table. Lines with words are header text; lines of numbers become table rows. */
function TableBlock({ lines }: { lines: string[] }) {
  const isNum = (t: string) => !/[A-Za-z]{4,}/.test(t) && /\d/.test(t);
  const head = lines.filter((l) => !isNum(l)).join(' ');
  const rows = lines.filter(isNum).map((l) => l.trim().split(/\s+/));
  return (
    <div className="w-tbl">
      {head && <div className="w-tbl-h">{head}</div>}
      <table><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table>
    </div>
  );
}

type Row = { key: number; block: ReportBlock; extra?: string[]; indices: number[] };
/** Comments for every block merged into one table row, so none are lost when consecutive table blocks are joined. */
const rowComments = (row: Row, built: ReturnType<typeof buildComments>) => row.indices.flatMap((i) => built.at.get(i) ?? []);

function openEditor(rows: Row[], built: ReturnType<typeof buildComments>) {
  const split = (c: Comment) => { const k = c.text.indexOf(':'); return { label: k > 0 ? c.text.slice(0, k) : c.code, text: (k > 0 ? c.text.slice(k + 1) : c.text).trim(), quote: c.quote }; };
  const ok = openAnnotatedEditor({
    rows: rows.map((row) => { const { block, extra } = row; return {
      kind: isRealHeading(block) ? 'heading' as const : block.block_type === 'table_text' ? 'table' as const : 'text' as const,
      text: block.block_type === 'table_text' ? [block.text, ...(extra ?? [])].join('  ·  ') : block.text,
      comments: rowComments(row, built).map(split),
    }; }),
    unplaced: built.unplaced.map(split),
  });
  if (!ok) alert('Allow pop-ups for this site, then press the button again.');
}

export function AnnotatedCopy({ mm, canToggle, teacher }: { mm: MM; canToggle?: boolean; teacher?: boolean }) {
  const [mode, setMode] = useState<'teacher' | 'student'>(teacher ? 'teacher' : 'student');
  const [blocks, setBlocks] = useState<ReportBlock[] | null>(null);
  const [err, setErr] = useState('');
  const map = mm.map;
  const { loadText } = mm;
  useEffect(() => {
    if (!map || blocks) return;
    let live = true;
    loadText().then((b) => { if (live) setBlocks(asTableRows(b)); }).catch(() => { if (live) setErr('The report text is not available for this copy.'); });
    return () => { live = false; };
  }, [map, blocks, loadText]);
  const built = useMemo(() => (map && blocks ? buildComments(map, blocks, mode) : null), [map, blocks, mode]);
  if (!map) return mm.checked ? <MarkGate mm={mm} teacher={teacher} /> : <section className="ws"><p className="w-note">Loading…</p></section>;
  const quotes = allStrands(map).flatMap((s) => s.evidence.map((e) => e.quote));
  const needsPrep = teacher && mode === 'teacher' && !hasAnnotations(map);
  // join consecutive table rows so a data table reads as one block
  const rows: Row[] = [];
  for (const b of blocks ?? []) {
    const last = rows[rows.length - 1];
    if (b.block_type === 'table_text' && last?.block.block_type === 'table_text') { (last.extra ??= []).push(b.text); last.indices.push(b.block_index); continue; }
    rows.push({ key: b.block_index, block: b, indices: [b.block_index] });
  }
  return (
    <section className="ws" aria-label="Annotated copy">
      <div className="w-annhead">
        <h2 style={{ fontSize: '1.4rem', marginRight: 'auto' }}>Annotated copy</h2>
        {canToggle && <div className="w-seg" role="group" aria-label="Comment style">
          <button type="button" aria-pressed={mode === 'teacher'} onClick={() => setMode('teacher')}>Teacher comments (for the IB)</button>
          <button type="button" aria-pressed={mode === 'student'} onClick={() => setMode('student')}>Student comments (detailed)</button>
        </div>}
        {teacher && <button className="w-btn yellow" type="button" disabled={!!mm.busy || !!hasAnnotations(map)} onClick={() => void mm.run('annotate')}>{mm.busy === 'annotate' ? 'Preparing…' : hasAnnotations(map) ? 'Annotated copy prepared' : 'Prepare annotated copy'}</button>}
        <button className="w-btn yellow" type="button" disabled={!built} onClick={() => { if (built) openEditor(rows, built); }}>Open editable annotated copy</button>
      </div>
      {needsPrep && <p className="w-note">These comments use the first sentence of each justification. Press Prepare annotated copy to shorten every comment to what was found and why the level is justified. It makes one extra call, only when you press it.</p>}
      {mm.error && <p role="alert" className="w-error">{mm.error}</p>}
      {err && <p className="w-note">{err}</p>}
      {blocks && blocks.some((b) => b.block_type === 'heading' && !isRealHeading(b)) && <p className="w-note">Some tables in the PDF are read as separate lines, so table cells can appear in a different order from the original report.</p>}
      {!blocks && !err && <p className="w-note">Loading the report text…</p>}
      {blocks && built && (
        <div className="w-sheet ws-print">
          <div className="title"><div className="w-mono">SEHS IA · {mode === 'teacher' ? 'Internal assessor comments' : 'Comments for the student'}</div>
            <h2 style={{ fontSize: '1.5rem' }}>Annotated copy</h2>
            <div className="w-mono" style={{ marginTop: 6 }}>Recommended {map.mark} / {map.maximum} · {map.criteria.map((c) => `${c.code} ${c.mark}`).join(' · ')}</div></div>
          {rows.map((row) => {
            const { key, block, extra } = row;
            const cm = rowComments(row, built);
            const isHead = isRealHeading(block);
            const tab = block.block_type === 'table_text';
            return (
              <div className="w-arow" key={key}>
                <div className={'txt' + (tab ? ' tab' : '')}>
                  {isHead ? <div className="hd">{block.text}</div> : tab ? <TableBlock lines={[block.text, ...(extra ?? [])]} /> : <p><Highlighted text={block.text} quotes={quotes} /></p>}
                </div>
                <div>{cm.map((c, i) => <div key={i} className={'w-cm ' + levelClass(c.level)}><span className="tl">{mode === 'teacher' ? 'Assessor' : 'Fix'}</span><b>{c.text.split(':')[0]}:</b>{c.text.slice(c.text.indexOf(':') + 1)}</div>)}</div>
              </div>
            );
          })}
          {built.unplaced.length > 0 && (
            <Fragment>
              <div className="w-arow"><div className="txt"><div className="hd">Strands with no quoted evidence</div><p>No text in the report body supports these strands, so there is nowhere to attach the comment.</p></div>
                <div>{built.unplaced.map((c, i) => <div key={i} className={'w-cm ' + levelClass(c.level)}><span className="tl">{mode === 'teacher' ? 'Assessor' : 'Fix'}</span>{c.text}</div>)}</div></div>
            </Fragment>
          )}
        </div>
      )}
      <p className="w-printnote">The editable copy opens in a new tab as one continuous report, with each comment in the right margin and a pointer to the statement it is about. There you can edit, add and delete comments, add a header or footer, save your edits and print to PDF (A4 portrait).</p>
    </section>
  );
}
