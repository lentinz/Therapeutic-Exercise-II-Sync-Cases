#!/usr/bin/env node
/**
 * build/build_guide.js — Instructor Guide generator (Word .docx) for the SIG interactive case series.
 *
 * Usage: node build/build_guide.js "<case shell .html>" "<case-engine.js>" "<out.docx>"
 * Needs the `docx` npm package (npm i -D docx@8).
 *
 * Reads the case shell's inline data (sandboxed vm, never a browser) plus case-engine.js's ACTIVITY_OBJECTIVES, so the
 * shared objectives never drift from the engine. Everything is optional and guarded: sections a case doesn't use are
 * skipped cleanly. Instructor-only fields: why, instructorNote, INSTRUCTOR_OVERVIEW, DISCUSSION_PROMPTS, REFERENCES,
 * DISCHARGE_KEY_POINTS. Supports conditionalTier (effectiveTier/effectiveWhy), DIFFERENTIAL, ROM_DATA + isTable,
 * CHART_REVIEW, DISCHARGE_OPTIONS, DECISION_STAGES and CONSEQUENCES.
 */
const fs = require('fs');
const vm = require('vm');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, AlignmentType,
  Bookmark, InternalHyperlink, ExternalHyperlink, ShadingType, BorderStyle, LevelFormat, PageBreak, Footer, PageNumber
} = require('docx');

const [shellPath, enginePath, outPath] = process.argv.slice(2);
if (!shellPath || !enginePath || !outPath) {
  console.error('Usage: node build_guide.js "<case shell .html>" "<case-engine.js>" "<out.docx>"');
  process.exit(1);
}

// ---------- Data extraction ----------
const FIELDS = ['CASE_NUMBER','CASE_TITLE','CASE_SCENE','PATIENT_INFO','GUEST_CREDIT','CASE_SPECIFIC_OBJECTIVES','CASE_TAKEAWAYS',
  'INSTRUCTOR_OVERVIEW','DISCUSSION_PROMPTS','REFERENCES','RANK_LIMIT','SLOT_PLAN','IDEAL_RANKING_NOTE','DOSAGE_NOTE',
  'SUBJ_QUESTIONS','SUBJ_LIMIT','SCREENING','SCREEN_LIMIT','SCREEN_TITLE','IMPSEARCH_TITLE','DIFFERENTIAL','DIFF_LIMIT','IMPSEARCH','IMPSEARCH_LIMIT',
  'IMPAIRMENTS','EXERCISES','ROM_DATA','CHART_REVIEW','CHART_REVIEW_TITLE','DISCHARGE_OPTIONS','DISCHARGE_TITLE','DISCHARGE_QUESTION',
  'DISCHARGE_WHY','DISCHARGE_PROMPT','DISCHARGE_KEY_POINTS','DECISION_STAGES','CONSEQUENCES'];
const html = fs.readFileSync(shellPath, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!scripts.length) throw new Error('No inline <script> data block found in ' + shellPath);
const code = scripts.join('\n') + '\n;__out = {' + FIELDS.map(f => `${f}: (typeof ${f} !== 'undefined' ? ${f} : undefined)`).join(',') + '};';
const sandbox = { __out: null };
vm.runInNewContext(code, sandbox, { timeout: 2000 });
const C = sandbox.__out;

const engine = fs.readFileSync(enginePath, 'utf8');
const objMatch = engine.match(/const ACTIVITY_OBJECTIVES = (\[[\s\S]*?\]);/);
const ACTIVITY_OBJECTIVES = objMatch ? vm.runInNewContext(objMatch[1]) : [];

// ---------- Helpers ----------
const TIER_FILL = { green: 'E1F7E9', yellow: 'FBF3DD', red: 'F7E6E1' };
const TIER_TEXT = { green: '1E7A43', yellow: '8A6D12', red: 'B0402E' };
const order = { green: 0, yellow: 1, red: 2 };
function effectiveTier(item) {
  if (item.tier) return item.tier;
  if (item.conditionalTier) return item.conditionalTier.tiers['0'] || item.conditionalTier.tiers[0];
  return undefined;
}
function effectiveWhy(item) {
  if (item.why) return item.why;
  if (item.conditionalTier) return item.conditionalTier.explanation;
  return undefined;
}
const byTier = a => [...a].sort((x, y) => (order[effectiveTier(x)] ?? 9) - (order[effectiveTier(y)] ?? 9));
const strip = s => String(s == null ? '' : s).replace(/<[^>]+>/g, '');
const FONT = 'Calibri';
const tx = (t, o = {}) => new TextRun({ text: strip(t), font: FONT, size: o.size || 22, bold: o.bold, italics: o.italics, color: o.color });
const P = (runs, o = {}) => new Paragraph({ children: (Array.isArray(runs) ? runs : [tx(runs)]), spacing: { after: o.after ?? 120 }, alignment: o.align, indent: o.indent });
let bmCount = 0; const toc = [];
function H1(text) {
  const id = 'sec' + (++bmCount); toc.push({ id, text });
  return new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 160 }, children: [new Bookmark({ id, children: [new TextRun({ text, font: FONT, size: 32, bold: true, color: '14213D' })] })] });
}
const H2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 220, after: 100 }, children: [new TextRun({ text: strip(text), font: FONT, size: 26, bold: true, color: '1E7F97' })] });
const H3 = text => new Paragraph({ spacing: { before: 160, after: 60 }, children: [new TextRun({ text: strip(text), font: FONT, size: 23, bold: true })] });
const bullets = items => items.map(t => new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 80 }, children: Array.isArray(t) ? t : [tx(t)] }));
const numbered = (items, ref) => items.map(t => new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 80 }, children: [tx(t)] }));
const label = (l, v) => P([tx(l + ': ', { bold: true }), tx(v)], { after: 60 });
const TOTAL_W = 9360;
const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9D2D9' };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(content, w, o = {}) {
  const runs = Array.isArray(content) ? content : [tx(content, { size: 19, bold: o.bold, color: o.color })];
  return new TableCell({ width: { size: w, type: WidthType.DXA }, borders, margins: { top: 60, bottom: 60, left: 100, right: 100 },
    shading: o.fill ? { fill: o.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined, children: [new Paragraph({ children: runs })] });
}
function table(widths, header, rows) {
  return new Table({ width: { size: TOTAL_W, type: WidthType.DXA }, columnWidths: widths, rows: [
    new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, widths[i], { bold: true, fill: 'EEF2F3' })) }),
    ...rows.map(r => new TableRow({ children: r.map((c, i) => (c && c.__tier)
      ? cell(c.__tier.toUpperCase(), widths[i], { bold: true, fill: TIER_FILL[c.__tier], color: TIER_TEXT[c.__tier] })
      : cell(c == null ? '' : c, widths[i])) }))
  ] });
}
const T = t => ({ __tier: t || '' });
const tierRun = t => tx((t || '—').toUpperCase(), { bold: true, color: TIER_TEXT[t] || '57657A' });
function tierCounts(items) {
  const c = { green: 0, yellow: 0, red: 0 }; items.forEach(i => { const t = effectiveTier(i); if (c[t] !== undefined) c[t]++; });
  return `${items.length} items: ${c.green} green, ${c.yellow} yellow, ${c.red} red`;
}

// Generic tiered category: summary table + per-item detail
function category(title, intro, items, nameKey, bodyKey, bodyLabel, limit) {
  if (!items || !items.length) return [];
  const out = [H1(title)];
  if (intro) out.push(P(intro));
  out.push(P([tx(tierCounts(items) + (limit ? `. Students pick ${limit}.` : '.'), { italics: true, color: '57657A' })]));
  out.push(table([3000, 1000, 5360], ['Item', 'Tier', 'Why this tier'], byTier(items).map(i => [strip(i[nameKey]), T(effectiveTier(i)), effectiveWhy(i) || ''])));
  out.push(H2('Item detail'));
  byTier(items).forEach(i => {
    out.push(H3(i[nameKey]));
    if (i.cat) out.push(label('Category', i.cat));
    if (i.desc) out.push(label('Description', i.desc));
    if (i.isTable && C.ROM_DATA) {
      out.push(label(bodyLabel, ''));
      const keys = Object.keys(C.ROM_DATA[0]);
      out.push(table(keys.map(() => Math.floor(TOTAL_W / keys.length)), keys, C.ROM_DATA.map(r => keys.map(k => r[k]))));
    } else if (i[bodyKey]) out.push(label(bodyLabel, i[bodyKey]));
    if (i.revealsImpairment && C.IMPAIRMENTS && C.IMPAIRMENTS[i.revealsImpairment]) out.push(label('Reveals impairment', C.IMPAIRMENTS[i.revealsImpairment].name));
    out.push(P([tx('Tier: ', { bold: true }), tierRun(effectiveTier(i))], { after: 60 }));
    if (i.conditionalTier) out.push(label('Conditional tier', `Depends on ${i.conditionalTier.dependsOn.join(', ')}. ${i.conditionalTier.explanation}`));
    if (i.why) out.push(label('Why', i.why));
  });
  return out;
}

// ---------- Build ----------
const body = [];
const caseName = `${C.CASE_NUMBER}: ${C.CASE_TITLE}`;

// Snapshot
body.push(H1('Case snapshot'));
if (C.CASE_SCENE) body.push(P([tx(C.CASE_SCENE, { italics: true })]));
(C.PATIENT_INFO || []).forEach(p => body.push(label(p.label, p.value)));
if (C.INSTRUCTOR_OVERVIEW) { body.push(H2('Working clinical picture (instructor only)')); body.push(P(C.INSTRUCTOR_OVERVIEW)); }

if (C.CASE_TAKEAWAYS && C.CASE_TAKEAWAYS.length) {
  body.push(H1('Key takeaways'));
  body.push(P([tx('Shown to every group at the top of the case summary.', { italics: true, color: '57657A' })]));
  body.push(...numbered(C.CASE_TAKEAWAYS.map(t => typeof t === 'object' ? `${t.heading}: ${t.body}` : t), 'num1'));
}

body.push(H1('Learning objectives'));
body.push(H2('Activity objectives (shared across all cases)'));
body.push(...numbered(ACTIVITY_OBJECTIVES, 'num2'));
if (C.CASE_SPECIFIC_OBJECTIVES && C.CASE_SPECIFIC_OBJECTIVES.length) { body.push(H2('Case-specific objectives')); body.push(...numbered(C.CASE_SPECIFIC_OBJECTIVES, 'num3')); }

// Grading mechanics
body.push(H1('How the case is graded'));
const rankLimit = C.RANK_LIMIT ?? 3, plan = C.SLOT_PLAN ?? [2, 1];
const mech = [];
if (C.SUBJ_QUESTIONS) mech.push(['Subjective interview', `Pick up to ${C.SUBJ_LIMIT} of ${C.SUBJ_QUESTIONS.length}`, 'Tiered; revealed on summary']);
if (C.SCREENING) mech.push([C.SCREEN_TITLE || 'Safety and Gross Movement Screening', `Pick ${C.SCREEN_LIMIT} of ${C.SCREENING.length}`, 'Tiered; revealed on summary']);
if (C.DIFFERENTIAL && C.DIFFERENTIAL.length) mech.push(['Differential diagnosis', `Pick ${C.DIFF_LIMIT} of ${C.DIFFERENTIAL.length}`, 'Tiered; revealed on summary']);
if (C.IMPSEARCH) mech.push([C.IMPSEARCH_TITLE || 'Body structure & function', `Pick ${C.IMPSEARCH_LIMIT} of ${C.IMPSEARCH.length}`, 'Tiered; only these picks reveal impairments']);
mech.push(['Impairment priority', `Rank revealed impairments; top ${rankLimit} carry forward`, 'Impairment tiers shown for reference; ranking discussed in debrief']);
mech.push(['Treatment', plan.slice(0, rankLimit).map((n, i) => `#${i + 1}: ${n} slot${n === 1 ? '' : 's'}`).join(', '), 'Menu tiers shown with reveal text; dosage not scored']);
(C.DECISION_STAGES || []).forEach(d => mech.push([d.title, d.parts.map(p => `Pick ${p.limit} of ${p.options.length}`).join('; '), 'Tiered; revealed on summary with reasoning']));
if (C.DISCHARGE_OPTIONS) mech.push([C.DISCHARGE_TITLE || 'Progression & Discharge', `Pick 1 of ${C.DISCHARGE_OPTIONS.length} + written response`, 'Pick tiered; writing not scored']);
body.push(table([2700, 3300, 3360], ['Stage', 'Constraint', 'Feedback'], mech));
body.push(...bullets([
  'Tiers are hidden during the case and revealed only on the Case Summary. Green = strong; yellow = acceptable, not optimal; red = unsafe or clearly inappropriate.',
  'Only impairments revealed by the objective items a group actually picked are available to rank, so weak test choices narrow later options.',
  'Write-in interventions are not auto-graded; they are flagged for the debrief.',
  ...(C.CONSEQUENCES && C.CONSEQUENCES.length ? ['Some poor picks carry forward: they add a short note to a later stage and are listed on the summary (see "Carried-forward consequences").'] : [])
]));

if (C.CHART_REVIEW && C.CHART_REVIEW.length) {
  body.push(H1(C.CHART_REVIEW_TITLE || 'Chart review'));
  body.push(P([tx('Ungraded. Every block must be opened before continuing.', { italics: true, color: '57657A' })]));
  C.CHART_REVIEW.forEach(c => { body.push(H3(c.name)); body.push(P(c.result)); });
}

body.push(...category('Subjective interview', null, C.SUBJ_QUESTIONS, 'q', 'a', "Patient's answer", C.SUBJ_LIMIT));
body.push(...category(C.SCREEN_TITLE || 'Safety and gross movement screening', null, C.SCREENING, 'name', 'result', 'Result', C.SCREEN_LIMIT));
if (C.DIFFERENTIAL && C.DIFFERENTIAL.length) body.push(...category('Differential diagnosis', null, C.DIFFERENTIAL, 'name', 'result', 'Result', C.DIFF_LIMIT));
body.push(...category(C.IMPSEARCH_TITLE || 'Body structure & function measurements', null, C.IMPSEARCH, 'name', 'result', 'Result', C.IMPSEARCH_LIMIT));

// Impairments
if (C.IMPAIRMENTS) {
  const imps = Object.entries(C.IMPAIRMENTS).map(([id, v]) => ({ id, ...v }));
  body.push(H1('Impairments'));
  body.push(P(`Students rank the impairments they revealed; the top ${rankLimit} carry forward to treatment.`));
  if (C.IDEAL_RANKING_NOTE) body.push(P([tx('Ranking note (shown to students): ', { bold: true }), tx(C.IDEAL_RANKING_NOTE)]));
  const revealedBy = id => (C.IMPSEARCH || []).concat(C.SCREENING || [], C.DIFFERENTIAL || []).filter(x => x.revealsImpairment === id).map(x => x.name).join(', ');
  body.push(table([2600, 900, 2160, 3700], ['Impairment', 'Tier', 'Revealed by', 'Why this tier'], byTier(imps).map(i => [i.name, T(i.tier), revealedBy(i.id), i.why || ''])));
}

// Interventions
if (C.EXERCISES) {
  body.push(H1('Interventions by impairment'));
  if (C.DOSAGE_NOTE) body.push(P([tx('Dosage note (shown to students): ', { bold: true }), tx(C.DOSAGE_NOTE)]));
  const DT = { resistance: 'Resistance (sets/reps/load)', hold: 'Hold (sets × hold time)', mobilization: 'Mobilization (sets × time × grade)', activity: 'Activity (free-text details)' };
  Object.entries(C.EXERCISES).forEach(([impId, list]) => {
    body.push(H2(`${impId.toUpperCase()} — ${C.IMPAIRMENTS && C.IMPAIRMENTS[impId] ? C.IMPAIRMENTS[impId].name : impId}`));
    body.push(table([2500, 900, 5960], ['Option', 'Tier', 'Reveal reasoning (shown after case)'], byTier(list).map(e => [e.name, T(e.tier), e.reveal || ''])));
    byTier(list).forEach(e => {
      body.push(H3(e.name));
      if (e.desc) body.push(label('Description', e.desc));
      body.push(label('Dosage type', DT[e.dosageType || 'resistance']));
      if (e.instructorNote) body.push(label('Instructor note', e.instructorNote));
    });
  });
}

// Decision stages
(C.DECISION_STAGES || []).forEach(d => {
  body.push(H1(d.title));
  if (d.intro) body.push(P([tx(d.intro, { italics: true })]));
  d.parts.forEach(p => {
    body.push(H2(p.heading || p.id));
    if (p.context) body.push(P(p.context));
    body.push(P([tx(`${p.instruction || ''} ${tierCounts(p.options)}.`, { italics: true, color: '57657A' })]));
    body.push(table([3600, 900, 4860], ['Option (shown to students)', 'Tier', 'Reveal reasoning'], byTier(p.options).map(o => [o.name + (o.desc ? ` — ${o.desc}` : ''), T(effectiveTier(o)), o.reveal || effectiveWhy(o) || ''])));
  });
});

// Consequences
if (C.CONSEQUENCES && C.CONSEQUENCES.length) {
  body.push(H1('Carried-forward consequences'));
  body.push(P('When any trigger item was picked, a short note appears on the named later stage and the summary lists it. Nothing earlier in the case is rewritten.'));
  const pools = [].concat(C.SUBJ_QUESTIONS || [], C.SCREENING || [], C.DIFFERENTIAL || [], C.IMPSEARCH || [], C.DISCHARGE_OPTIONS || []);
  (C.DECISION_STAGES || []).forEach(d => d.parts.forEach(p => pools.push(...p.options)));
  const nm = id => { const it = pools.find(x => x.id === id); return it ? strip(it.q || it.name) : id; };
  const stageName = s => { const d = (C.DECISION_STAGES || []).find(x => x.id === s); return d ? d.title : ({ treatment: 'Treatment', impairments: 'Impairment Priority', discharge: 'Discharge' }[s] || s); };
  body.push(table([2600, 1600, 5160], ['Trigger pick(s)', 'Appears on', 'Note shown / summary explanation'],
    C.CONSEQUENCES.map(c => [c.trigger.map(nm).join(' OR '), stageName(c.stage), [tx(c.text, { size: 19 }), tx('  Summary: ', { size: 19, bold: true }), tx(c.summary || '', { size: 19 })]])));
}

// Discharge
if (C.DISCHARGE_OPTIONS && C.DISCHARGE_OPTIONS.length) {
  body.push(H1(C.DISCHARGE_TITLE || 'Progression & discharge'));
  if (C.DISCHARGE_QUESTION) body.push(P(C.DISCHARGE_QUESTION));
  body.push(table([2600, 900, 5860], ['Option', 'Tier', 'Reveal reasoning'], byTier(C.DISCHARGE_OPTIONS).map(o => [o.name, T(o.tier), o.reveal || ''])));
  if (C.DISCHARGE_KEY_POINTS) { body.push(H2('Key points for the written response')); body.push(P(C.DISCHARGE_KEY_POINTS)); }
}

if (C.DISCUSSION_PROMPTS && C.DISCUSSION_PROMPTS.length) { body.push(H1('Debrief discussion prompts')); body.push(...numbered(C.DISCUSSION_PROMPTS, 'num4')); }

if (C.REFERENCES && C.REFERENCES.length) {
  body.push(H1('References'));
  C.REFERENCES.forEach(r => body.push(P(typeof r === 'string' ? [tx(r, { size: 20 })] :
    [tx(r.text + ' ', { size: 20 }), new ExternalHyperlink({ link: r.url, children: [new TextRun({ text: r.url, style: 'Hyperlink', font: FONT, size: 20 })] })])));
}

// Title page + TOC (built after body so toc[] is populated)
const front = [
  new Paragraph({ spacing: { before: 1600, after: 120 }, children: [tx('DPHT 7250: THERAPEUTIC EXERCISE II', { bold: true, color: '1E7F97', size: 22 })] }),
  new Paragraph({ spacing: { after: 120 }, children: [tx(caseName, { bold: true, size: 48 })] }),
  new Paragraph({ spacing: { after: 240 }, children: [tx('Instructor Guide', { size: 32, color: '57657A' })] }),
  new Paragraph({ spacing: { after: 240 }, children: [tx('Instructor Guide — not for student distribution', { bold: true, color: 'B0402E', size: 22 })] }),
  ...(C.GUEST_CREDIT ? [P(C.GUEST_CREDIT)] : []),
  P('Case author: Zachary Lentini, PT, DPT'),
  P([tx(`Generated ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })} from the case file.`, { italics: true, color: '57657A', size: 20 })]),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ spacing: { after: 160 }, children: [tx('Contents', { bold: true, size: 32 })] }),
  ...toc.map(t => new Paragraph({ spacing: { after: 60 }, children: [new InternalHyperlink({ anchor: t.id, children: [new TextRun({ text: t.text, style: 'Hyperlink', font: FONT, size: 22 })] })] })),
  new Paragraph({ children: [new PageBreak()] })
];

const numCfg = ref => ({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] });
const doc = new Document({
  creator: 'DPHT 7250', title: `${caseName} — Instructor Guide`,
  styles: { default: { document: { run: { font: FONT, size: 22 } } } },
  numbering: { config: [
    { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
    numCfg('num1'), numCfg('num2'), numCfg('num3'), numCfg('num4')
  ] },
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [tx(`${caseName} — Instructor Guide — page `, { size: 16, color: '57657A' }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '57657A', font: FONT })] })] }) },
    children: [...front, ...body]
  }]
});
Packer.toBuffer(doc).then(buf => { fs.writeFileSync(outPath, buf); console.log('Wrote ' + outPath + ' (' + toc.length + ' sections)'); });
