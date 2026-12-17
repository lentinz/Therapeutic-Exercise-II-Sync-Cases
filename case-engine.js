// ============================================================
// case-engine.js — SHARED navigation, rendering, and logic.
// Identical across every case file. Do NOT put case-specific
// content here — that lives in each case's own <script> block
// (CASE_NUMBER, CASE_TITLE, SUBJ_QUESTIONS, EXERCISES, etc.),
// defined BEFORE this file loads.
//
// To update every case at once, edit this file (or case-styles.css)
// and re-upload — no per-case changes needed.
// ============================================================

const COURSE_TITLE = "DPHT 7250: THERAPEUTIC EXERCISE II";
// Optional per-case override for the screening section's title (SCREEN_TITLE) and subtitle (SCREEN_SUB).
const SCREEN_SECTION_TITLE = (typeof SCREEN_TITLE !== 'undefined' && SCREEN_TITLE) || 'Safety and Gross Movement Screening';
// Optional per-case override for the impairment-measure section's title (IMPSEARCH_TITLE) and subtitle (IMPSEARCH_SUB).
const IMPSEARCH_SECTION_TITLE = (typeof IMPSEARCH_TITLE !== 'undefined' && IMPSEARCH_TITLE) || 'Body Structure & Function Measurements';
const STORAGE_KEY = 'caseProgress::' + CASE_NUMBER + '::' + CASE_TITLE;

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state, current, maxVisited }));
  } catch (e) { /* storage unavailable or full — fail silently, not critical */ }
}
function loadSavedProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function clearSavedProgress() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
}
function resumeSavedProgress() {
  const saved = loadSavedProgress();
  if (saved) {
    Object.assign(state, saved.state);
    current = saved.current;
    maxVisited = saved.maxVisited;
  }
  initShell();
  render();
  focusStageHeading();
}
function discardSavedProgressAndStart() {
  clearSavedProgress();
  current = 0; maxVisited = 0;
  initShell();
  render();
  focusStageHeading();
}
function renderResumePrompt() {
  initShell();
  document.getElementById('main').innerHTML = `
    <div class="eyebrow">WELCOME BACK</div>
    <h1 class="stage-title">Resume Your Progress?</h1>
    <p class="lede">This browser has saved progress for this case, likely from a session that got interrupted.</p>
    <div class="panel">
      <button class="btn" onclick="resumeSavedProgress()">Resume where I left off</button>
      <button class="btn secondary" style="margin-left:10px;" onclick="discardSavedProgressAndStart()">Start fresh</button>
    </div>
  `;
  focusStageHeading();
}

const AUTHOR_CREDIT = "Case author: Zachary Lentini, PT, DPT";
// Optional per-case guest-contributor credit. When a case shell defines GUEST_CREDIT as a non-empty
// string, it's shown stacked above the author credit in the same fixed-position box. When it's left
// undefined or empty, nothing changes (Cases 1 and 5B are unaffected).

// Optional per-case "Progression & Discharge" stage (defined by DISCHARGE_OPTIONS in the case shell). When present it
// sits between Treatment (index 7) and Case Summary, which then moves from index 8 to 9. Cases without it are unchanged.
const HAS_DISCHARGE = (typeof DISCHARGE_OPTIONS !== 'undefined') && Array.isArray(DISCHARGE_OPTIONS) && DISCHARGE_OPTIONS.length > 0;
// Optional per-case chart review panel on the Case Intro page (CHART_REVIEW = [{id,name,desc,result}]).
const HAS_CHART = (typeof CHART_REVIEW !== 'undefined') && Array.isArray(CHART_REVIEW) && CHART_REVIEW.length > 0;
// Optional per-case decision stages (DECISION_STAGES = [{id, label, eyebrow, title, intro, parts:[{id, heading, context,
// instruction, limit, options:[{id, name, desc?, tier | conditionalTier, reveal}]}]}]). Each one is a tiered pick-N stage
// (e.g. a patient-education or follow-up-visit decision) placed after Treatment and before Discharge/Summary, in array
// order. Parts inside a stage unlock one at a time. Picks can be changed until the group continues, then they lock.
const DECISION_LIST = (typeof DECISION_STAGES !== 'undefined' && Array.isArray(DECISION_STAGES)) ? DECISION_STAGES : [];
// Optional per-case carried-forward consequences (CONSEQUENCES = [{id, trigger:[itemIds], stage, part?, text, summary}]).
// When ANY trigger item was picked earlier, `text` appears as a short "carried forward" note on the named later stage
// ('impairments', 'treatment', a decision stage id, or 'discharge'; `part` optionally pins it above one decision-stage
// part), and `summary` is listed on the Case Summary. A consequence never rewrites earlier content.
const CONSEQUENCE_LIST = (typeof CONSEQUENCES !== 'undefined' && Array.isArray(CONSEQUENCES)) ? CONSEQUENCES : [];
const STAGE_KEYS = ['welcome','intro','subjOpen','subjInterview','objOpen','objExamine','impairments','treatment']
  .concat(DECISION_LIST.map(d => 'decision:' + d.id))
  .concat(HAS_DISCHARGE ? ['discharge'] : [])
  .concat(['summary']);
const STAGES = ["Welcome & Objectives","Case Intro","Subjective: Reflect","Subjective: Interview","Objective: Reflect","Objective: Examine","Impairment Priority","Treatment: Interventions & Dosage"]
  .concat(DECISION_LIST.map(d => d.label || d.title))
  .concat(HAS_DISCHARGE ? [(typeof DISCHARGE_STAGE_LABEL !== 'undefined' && DISCHARGE_STAGE_LABEL) || "Progression & Discharge"] : [])
  .concat(["Case Summary"]);
function stageIndex(key) { return STAGE_KEYS.indexOf(key); }
let current = 0;
let maxVisited = 0;

const state = {
  groupName: "",
  subjOpenLocked: false,
  subjLocked: false,
  objOpenLocked: false,
  objLocked: false,
  subjOpen: "", subjPicked: [],
  objOpen: "",
  screeningPicked: [], differentialPicked: [], impairmentSearchPicked: [],
  impairmentOrder: [], topPriorities: [],
  exerciseSlots: {},   // { impId: [ {type:'menu', idx} | {type:'other', text} ] }
  otherShown: {},       // { impId: true } — write-in input row is open but not yet committed to a slot
  dosage: {},           // { impId_slotIdx: {sets,reps,loadtype,loadval,rationale} }
  otherInterventions: "",
  chartOpened: [],      // ids of chart review blocks the student has opened (only used when CHART_REVIEW is defined)
  dischargePick: "", dischargeWhy: "", dischargeRationale: "", dischargeLocked: false,  // only used when DISCHARGE_OPTIONS is defined
  decisionPicks: {},    // { partId: [optionIds] } — only used when DECISION_STAGES is defined
  decisionLocked: {}    // { stageId: true }
};

const TIER_DOT = { green: '<span class="tier-dot tier-green"></span>', yellow: '<span class="tier-dot tier-yellow"></span>', red: '<span class="tier-dot tier-red"></span>' };
const TIER_LABEL = { green: 'Green — strong choice', yellow: 'Yellow — acceptable choice', red: 'Red — not advised' };
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
shuffleInPlace(SUBJ_QUESTIONS);
shuffleInPlace(SCREENING);
if (typeof DIFFERENTIAL !== 'undefined') shuffleInPlace(DIFFERENTIAL);
shuffleInPlace(IMPSEARCH);
if (HAS_DISCHARGE) shuffleInPlace(DISCHARGE_OPTIONS);
DECISION_LIST.forEach(d => (d.parts || []).forEach(p => { if (p.shuffle !== false) shuffleInPlace(p.options); }));
Object.keys(EXERCISES).forEach(k => shuffleInPlace(EXERCISES[k]));


function revealedImpairmentIds() {
  // Any of the three objective categories can reveal an impairment, not just Body Structure & Function —
  // most commonly it'll be the latter, but a sufficiently specific Screening or Differential item can too.
  const sources = [
    { picked: state.screeningPicked, items: (typeof SCREENING !== 'undefined' ? SCREENING : []) },
    { picked: state.differentialPicked, items: (typeof DIFFERENTIAL !== 'undefined' ? DIFFERENTIAL : []) },
    { picked: state.impairmentSearchPicked, items: (typeof IMPSEARCH !== 'undefined' ? IMPSEARCH : []) }
  ];
  const raw = [];
  sources.forEach(src => {
    (src.picked || []).forEach(id => {
      const item = src.items.find(x => x.id === id);
      if (item && item.revealsImpairment) raw.push(item.revealsImpairment);
    });
  });
  return [...new Set(raw)]; // dedupe — multiple items (even across categories) can reveal the same impairment
}

function renderSidebar() {
  document.getElementById('stageList').innerHTML = STAGES.map((s,i) => {
    let cls = i === current ? 'active' : (i <= maxVisited ? 'done' : '');
    const clickable = i <= maxVisited && i !== current;
    return `<li class="stage-item ${cls}" ${clickable ? `style="cursor:pointer;" onclick="goTo(${i})"` : ''}>${s}</li>`;
  }).join('');
}

function goTo(stage) { current = stage; if (stage > maxVisited) maxVisited = stage; render(); window.scrollTo(0,0); closeSidebar(); focusStageHeading(); }

// Moves keyboard/screen-reader focus to the new page's main heading after a stage change, so
// assistive tech is told the view changed (not called from render() itself — render() also runs
// after in-place selection toggles, where yanking focus back up to the heading would be disorienting).
function focusStageHeading() {
  const main = document.getElementById('main');
  const heading = main && main.querySelector('h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

function render() {
  renderSidebar();
  let html = RENDERERS[current]();
  if (current > 0) {
    html = `<button class="btn secondary small" style="margin-bottom:20px;" onclick="goTo(${current-1})">&larr; Back</button>` + html;
  }
  document.getElementById('main').innerHTML = html;
  updateCaseRefVisibility();
  refreshCaseRef();
  if (current === 6) initDragList();
  if (current === 0) checkWelcomeReady();
  if (current === 2) checkMinWords('subjOpenInput','subjContinueBtn',10);
  if (current === 5) checkMinWords('objOpenInput','objContinueBtn',10);
  if (STAGE_KEYS[current] === 'discharge') checkDischargeReady();
  saveProgress();
}

function wordCount(text) {
  const t = (text || '').trim();
  return t.length === 0 ? 0 : t.split(/\s+/).length;
}
function checkMinWords(textareaId, btnId, min) {
  const ta = document.getElementById(textareaId);
  const btn = document.getElementById(btnId);
  if (!ta || !btn) return;
  const wasDisabled = btn.disabled;
  btn.disabled = wordCount(ta.value) < min;
  if (wasDisabled && !btn.disabled) announce('Minimum word count reached — the Continue button is now available.');
}
function checkWelcomeReady() {
  const nameEl = document.getElementById('groupNameInput');
  const ackEl = document.getElementById('ackCheckbox');
  const btn = document.getElementById('welcomeContinueBtn');
  if (!nameEl || !ackEl || !btn) return;
  const wasDisabled = btn.disabled;
  btn.disabled = !(nameEl.value.trim().length > 0 && ackEl.checked);
  if (wasDisabled && !btn.disabled) announce('The Begin button is now available.');
}

const RENDERERS = [renderWelcome, renderIntro, renderSubjOpen, renderSubjInterview, renderObjOpen, renderObjExamine, renderImpairments, renderTreatment]
  .concat(DECISION_LIST.map(d => () => renderDecisionStage(d)))
  .concat(HAS_DISCHARGE ? [renderDischarge] : [])
  .concat([renderSummary]);

const ACTIVITY_OBJECTIVES = [
  'Prioritize subjective and objective examination items under a limited-selection constraint that mirrors real clinical time pressure.',
  'Differentiate higher-yield clinical findings from lower-yield or misleading ones based on the case presentation.',
  'Rank impairments according to their clinical relevance to the case.',
  'Prescribe exercise-based interventions, including exercise selection and dosage, that address a prioritized impairment.',
  'Justify clinical decisions using sound reasoning rather than guesswork, such as citing specific subjective or objective findings.',
  'Communicate clinical reasoning in an effective manner during small-group and large-group discussion.'
];

function renderWelcome() {
  return `
    <div class="eyebrow">DPHT 7250: THERAPEUTIC EXERCISE II</div>
    <h1 class="stage-title">Welcome</h1>
    <p class="lede">Before you begin, review the activity objectives and how this case works, then enter your group's information below.</p>

    <div class="panel">
      <h3 style="margin-top:0;">Activity Objectives</h3>
      <ol style="padding-left:20px; margin:0;">
        ${ACTIVITY_OBJECTIVES.map(o => `<li style="margin-bottom:8px;">${o}</li>`).join('')}
      </ol>
      ${CASE_SPECIFIC_OBJECTIVES.length ? `
        <h3>Case-Specific Objectives</h3>
        <ol style="padding-left:20px; margin:0;">
          ${CASE_SPECIFIC_OBJECTIVES.map(o => `<li style="margin-bottom:8px;">${o}</li>`).join('')}
        </ol>
      ` : ''}
    </div>

    <div class="panel dim">
      <h3 style="margin-top:0;">How This Works</h3>
      <ul style="padding-left:20px; margin:0;">
        <li style="margin-bottom:8px;">This case moves through a fixed sequence of stages. Once you continue past a selection stage, those choices lock in \u2014 you can revisit it to review, but not to change it. Your impairment ranking and exercise/dosage choices are the exception and can still be changed anytime before you finish.</li>
        <li style="margin-bottom:8px;">Within the objective exam, sections unlock one at a time, in order \u2014 you\u2019ll need to fully complete one section before the next becomes available.</li>
        <li style="margin-bottom:8px;">Quality ratings (green/yellow/red) on your choices are hidden until the very end \u2014 you won't get real-time right/wrong feedback as you go. That's intentional: it's meant to make you reason the way you would in practice, not hunt for hints.</li>
        <li style="margin-bottom:8px;">A less appropriate choice earlier in the case can affect what's available to you later \u2014 for example, what you choose to test determines which impairments you're able to prioritize afterward. There's no way to go back and add a finding you didn't originally test for.</li>
        <li style="margin-bottom:8px;"><strong>Your progress is automatically saved in this browser as you go.</strong> If you accidentally close or refresh the page, reopening it will offer to resume right where you left off. This only works on the same device and browser, though — switching computers mid-case will lose your progress, so stick with one device for the whole session.</li>
        <li>Expect this case to take roughly 20\u201330 minutes.</li>
      </ul>
    </div>

    <div class="panel">
      <label for="groupNameInput" style="font-weight:600; display:block; margin-bottom:10px;">Enter the names of everyone in your group (one per line, or separated by commas).</label>
      <textarea id="groupNameInput" placeholder="e.g. Jane Smith, Alex Lee, Priya Patel" oninput="state.groupName = this.value; checkWelcomeReady(); saveProgress();">${state.groupName}</textarea>
      <div class="note">This will appear on your completion certificate at the end of the case.</div>
      <div style="margin-top:16px; display:flex; gap:10px; align-items:flex-start;">
        <input type="checkbox" id="ackCheckbox" onclick="checkWelcomeReady()" style="margin-top:3px;">
        <label for="ackCheckbox" style="font-size:13.5px;">By beginning this case, our group confirms that every member is expected to contribute to the discussion and decisions made throughout, and that each team member will individually submit the resulting Case Completion Record to Canvas for participation credit.</label>
      </div>
    </div>

    <button class="btn" id="welcomeContinueBtn" disabled onclick="saveAndGo('groupNameInput','groupName',1)">Begin</button>
  `;
}
// Intro image sizing. Optional per-case CASE_IMAGE_MODE:
//   'banner' (default, unchanged for existing cases): full-width 260px strip, cropped to fit; CASE_IMAGE_POSITION
//            (default 'center 30%') sets which part of the image stays in view.
//   'natural': shows the whole image at its own proportions (any width/height ratio), full width of the column,
//            capped at 520px tall so a portrait image doesn't push the content off screen. Nothing is cropped.
function introImageStyle() {
  const mode = (typeof CASE_IMAGE_MODE !== 'undefined' && CASE_IMAGE_MODE) || 'banner';
  const base = 'border:1px solid var(--line); margin-bottom:18px; display:block;';
  if (mode === 'natural') return 'max-width:100%; width:auto; height:auto; max-height:520px; margin-left:auto; margin-right:auto; ' + base;
  const pos = (typeof CASE_IMAGE_POSITION !== 'undefined' && CASE_IMAGE_POSITION) || 'center 30%';
  return 'width:100%; height:260px; object-fit:cover; object-position:' + pos + '; ' + base;
}
function renderIntro() {
  const imageBlock = (typeof CASE_IMAGE !== 'undefined' && CASE_IMAGE)
    ? `<img src="${CASE_IMAGE}" alt="${(typeof CASE_IMAGE_ALT !== 'undefined' && CASE_IMAGE_ALT) || (CASE_TITLE + ' — clinical scene')}" style="${introImageStyle()}">`
    : `<div style="width:100%; height:220px; border:1px dashed var(--line-strong); background:var(--paper-dim); margin-bottom:18px; display:flex; align-items:center; justify-content:center;"><span style="color:var(--ink-soft); font-size:13.5px;">Image placeholder — patient / treatment setting</span></div>`;
  const patientRows = (typeof PATIENT_INFO !== 'undefined' ? PATIENT_INFO : [])
    .map(p => `<p><strong>${p.label}:</strong> ${p.value}</p>`).join('');
  return `
    <div class="eyebrow">${CASE_NUMBER.toUpperCase()}</div>
    <h1 class="stage-title">${CASE_TITLE}</h1>
    <p class="lede" style="font-style:italic;">${CASE_SCENE}</p>
    ${imageBlock}
    <div class="panel">
      ${patientRows}
    </div>
    ${renderChartReviewBlock()}
    <button class="btn" ${HAS_CHART && !allChartOpened() ? 'disabled' : ''} onclick="goTo(2)">Begin Subjective Interview</button>
    ${HAS_CHART && !allChartOpened() ? `<div class="note">Open all ${CHART_REVIEW.length} chart review blocks to continue.</div>` : ''}
  `;
}

function allChartOpened() {
  return !HAS_CHART || CHART_REVIEW.every(c => state.chartOpened.includes(c.id));
}
function openChartBlock(id) {
  if (!state.chartOpened.includes(id)) state.chartOpened.push(id);
  render();
  announce(`${state.chartOpened.length} of ${CHART_REVIEW.length} chart review blocks opened.`);
  refocusAfterToggle('chart_' + id, '[data-cat="chartReview"]');
}
function renderChartReviewBlock() {
  if (!HAS_CHART) return '';
  const title = (typeof CHART_REVIEW_TITLE !== 'undefined' && CHART_REVIEW_TITLE) || 'Chart Review';
  const intro = (typeof CHART_REVIEW_INTRO !== 'undefined' && CHART_REVIEW_INTRO) || 'Before you see the patient, review her chart. Click each block to open it. All blocks must be opened to continue.';
  return `
    <div class="obj-category" data-cat="chartReview">
      <h3>${title} <span class="counter"><strong>${state.chartOpened.length} / ${CHART_REVIEW.length}</strong> opened</span></h3>
      <div class="cat-sub">${intro}</div>
      <div class="tile-grid">
        ${CHART_REVIEW.map(c => {
          const open = state.chartOpened.includes(c.id);
          return `<button class="tile ${open ? 'selected' : ''}" ${open ? 'disabled' : `onclick="openChartBlock('${c.id}')"`} aria-pressed="${open}" id="chart_${c.id}">
            <span class="category-label">${c.desc}</span>${c.name}
          </button>`;
        }).join('')}
      </div>
      ${CHART_REVIEW.filter(c => state.chartOpened.includes(c.id)).map(c => `<div class="finding"><span class="finding-tag">${c.name}</span>${c.result}</div>`).join('')}
    </div>
  `;
}

function renderSubjOpen() {
  const locked = state.subjOpenLocked;
  return `
    <div class="eyebrow">SUBJECTIVE — REFLECT</div>
    <h1 class="stage-title">Initial Thoughts</h1>
    <p class="lede">Before interviewing the patient, consider what you already know from the case introduction.</p>
    <div class="panel">
      <label for="subjOpenInput" style="font-weight:600; display:block; margin-bottom:10px;">What are your initial thoughts on this case? What are you curious about or concerned about? (minimum 10 words)</label>
      <textarea id="subjOpenInput" placeholder="Type your reasoning here..." ${locked ? 'readonly' : ''} oninput="state.subjOpen = this.value; checkMinWords('subjOpenInput','subjContinueBtn',10); saveProgress();">${state.subjOpen}</textarea>
    </div>
    <button class="btn" id="subjContinueBtn" disabled onclick="state.subjOpenLocked = true; saveAndGo('subjOpenInput','subjOpen',3);">Continue to Interview</button>
    <div class="note">${locked ? 'Your response is locked in.' : "You won't be able to change your answer once you move on to the next page."}</div>
  `;
}

function renderSubjInterview() {
  const picked = state.subjPicked;
  const locked = state.subjLocked;
  return `
    <div class="eyebrow">SUBJECTIVE — INTERVIEW</div>
    <h1 class="stage-title">Select Your Questions</h1>
    <p class="lede">Choose the questions you'd prioritize asking this patient. You may select up to ${SUBJ_LIMIT} of ${SUBJ_QUESTIONS.length}.${locked ? ' Your selections are locked in and shown read-only below.' : ' Once selected, a question is locked in — choose carefully.'}</p>
    <div class="counter">Selected: <strong>${picked.length} / ${SUBJ_LIMIT}</strong></div>
    <div class="tile-grid" data-cat="subjInterview">
      ${SUBJ_QUESTIONS.map(q => {
        const isSel = picked.includes(q.id);
        const limitReached = !locked && !isSel && picked.length >= SUBJ_LIMIT;
        const inert = locked || isSel || limitReached;
        return `
        <button class="tile ${isSel ? 'selected' : ''}" ${inert ? 'disabled' : ''} aria-pressed="${isSel}" ${limitReached ? `title="Selection limit of ${SUBJ_LIMIT} reached"` : ''} ${inert ? '' : `onclick="toggleSubj('${q.id}')"`} id="subj_${q.id}">
          <span class="category-label">${q.cat}</span>${q.q}
        </button>
      `;
      }).join('')}
    </div>
    <div>
      ${picked.map(id => {
        const q = SUBJ_QUESTIONS.find(x => x.id === id);
        return `<div class="finding"><span class="finding-tag">${q.q}</span>${q.a}</div>`;
      }).join('')}
    </div>
    <button class="btn" ${picked.length === 0 ? 'disabled' : ''} onclick="state.subjLocked = true; goTo(4);">Continue to Objective Exam</button>
    <div class="note">${state.subjLocked ? 'Your selections are locked in.' : "You won't be able to change your selections once you move on to the next page."}</div>
  `;
}
function toggleSubj(id) { toggleInArr(state.subjPicked, id, SUBJ_LIMIT); render(); announce(`${state.subjPicked.length} of ${SUBJ_LIMIT} questions selected.`); refocusAfterToggle('subj_' + id, '[data-cat="subjInterview"]'); }

function renderObjOpen() {
  const locked = state.objOpenLocked;
  return `
    <div class="eyebrow">OBJECTIVE — REFLECT</div>
    <h1 class="stage-title">What Would You Test?</h1>
    <p class="lede">Based on the subjective findings so far, what do you want to examine and why?</p>
    <div class="panel">
      <label for="objOpenInput" style="font-weight:600; display:block; margin-bottom:10px;">What would you want to test, and what are you hoping to rule in or out? (minimum 10 words)</label>
      <textarea id="objOpenInput" placeholder="Type your reasoning here..." ${locked ? 'readonly' : ''} oninput="state.objOpen = this.value; checkMinWords('objOpenInput','objContinueBtn',10); saveProgress();">${state.objOpen}</textarea>
    </div>
    <button class="btn" id="objContinueBtn" disabled onclick="state.objOpenLocked = true; saveAndGo('objOpenInput','objOpen',5);">Continue to Exam Selection</button>
    <div class="note">${locked ? 'Your response is locked in.' : "You won't be able to change your answer once you move on to the next page."}</div>
  `;
}

function romTableHtml() {
  return `<table class="rom-table">
    <tr><th>Plane</th><th>AROM (R)</th><th>AROM (L)</th><th>PROM (R)</th><th>PROM (L)</th></tr>
    ${ROM_DATA.map(r => `<tr><td>${r.plane}</td><td>${r.aromR}</td><td>${r.aromL}</td><td>${r.promR}</td><td>${r.promL}</td></tr>`).join('')}
  </table>`;
}

function renderObjCategory(title, sub, items, picked, limit, toggleFn, locked, unlocked, isLast) {
  const requirementText = isLast ? `select ${limit} to continue` : `select ${limit} to unlock the next section`;
  if (!unlocked) {
    return `
      <div class="obj-category obj-category-locked">
        <h3>${title}</h3>
        <div class="cat-sub">${sub}</div>
        <div class="locked-message">&#128274; Complete the section above to unlock this one.</div>
      </div>
    `;
  }
  return `
    <div class="obj-category" data-cat="${toggleFn}">
      <h3>${title}</h3>
      <div class="cat-sub">${sub} — ${requirementText} <span class="counter"><strong>${picked.length} / ${limit}</strong></span></div>
      <div class="tile-grid">
        ${items.map(it => {
          const isSel = picked.includes(it.id);
          const limitReached = !locked && !isSel && picked.length >= limit;
          const inert = locked || isSel || limitReached;
          return `
          <button class="tile ${isSel ? 'selected' : ''}" ${inert ? 'disabled' : ''} aria-pressed="${isSel}" ${limitReached ? `title="Selection limit of ${limit} reached"` : ''} ${inert ? '' : `onclick="${toggleFn}('${it.id}')"`} id="objitem_${toggleFn}_${it.id}">
            <span class="category-label">${it.desc}</span>${it.name}
          </button>
        `;
        }).join('')}
      </div>
      ${picked.map(id => {
        const it = items.find(x => x.id === id);
        if (it.isTable) return `<div class="finding"><span class="finding-tag">${it.name}</span>${romTableHtml()}</div>`;
        return `<div class="finding"><span class="finding-tag">${it.name}</span>${it.result}</div>`;
      }).join('')}
    </div>
  `;
}

function renderObjExamine() {
  const hasDifferential = typeof DIFFERENTIAL !== 'undefined' && DIFFERENTIAL.length > 0;
  const locked = state.objLocked;
  const categories = [
    { title: SCREEN_SECTION_TITLE, sub: (typeof SCREEN_SUB !== 'undefined' && SCREEN_SUB) || 'Rule out non-musculoskeletal sources and assess gross movement patterns', items: SCREENING, picked: state.screeningPicked, limit: SCREEN_LIMIT, toggleFn: 'toggleScreening' },
    { title: IMPSEARCH_SECTION_TITLE, sub: (typeof IMPSEARCH_SUB !== 'undefined' && IMPSEARCH_SUB) || 'Only impairments revealed here will be available to prioritize next', items: IMPSEARCH, picked: state.impairmentSearchPicked, limit: IMPSEARCH_LIMIT, toggleFn: 'toggleImpSearch' }
  ];
  if (hasDifferential) {
    categories.push({ title: 'Differential Diagnosis Assessments', sub: 'Differentiate between plausible sources of the presentation', items: DIFFERENTIAL, picked: state.differentialPicked, limit: DIFF_LIMIT, toggleFn: 'toggleDifferential' });
  }

  const lastCategory = categories[categories.length - 1];
  const continueDisabled = lastCategory.picked.length < lastCategory.limit;

  return `
    <div class="eyebrow">OBJECTIVE — EXAMINE</div>
    <h1 class="stage-title">Select Your Tests and Measures</h1>
    <p class="lede">Complete each section in order — screening first, then impairment measures, then differential assessments.${locked ? ' Your selections are locked in and shown read-only below.' : ' Once selected, an item is locked in — choose carefully.'}</p>
    ${categories.map((c, i) => {
      const unlocked = locked || i === 0 || categories[i - 1].picked.length >= categories[i - 1].limit;
      return renderObjCategory(String.fromCharCode(65 + i) + '. ' + c.title, c.sub, c.items, c.picked, c.limit, c.toggleFn, locked, unlocked, i === categories.length - 1);
    }).join('')}
    <button class="btn" ${continueDisabled ? 'disabled' : ''} onclick="state.objLocked = true; goTo(6);">Continue to Impairment Priority</button>
    <div class="note">${state.objLocked ? 'Your selections are locked in.' : "You won't be able to change your selections once you move on to the next page."}</div>
  `;
}
function toggleScreening(id) { toggleInArr(state.screeningPicked, id, SCREEN_LIMIT); render(); announce(`${state.screeningPicked.length} of ${SCREEN_LIMIT} selected.`); refocusAfterToggle('objitem_toggleScreening_' + id, '[data-cat="toggleScreening"]'); }
function toggleDifferential(id) { toggleInArr(state.differentialPicked, id, DIFF_LIMIT); render(); announce(`${state.differentialPicked.length} of ${DIFF_LIMIT} selected.`); refocusAfterToggle('objitem_toggleDifferential_' + id, '[data-cat="toggleDifferential"]'); }
function toggleImpSearch(id) { toggleInArr(state.impairmentSearchPicked, id, IMPSEARCH_LIMIT); render(); announce(`${state.impairmentSearchPicked.length} of ${IMPSEARCH_LIMIT} selected.`); refocusAfterToggle('objitem_toggleImpSearch_' + id, '[data-cat="toggleImpSearch"]'); }
function toggleInArr(arr, id, limit) {
  const i = arr.indexOf(id);
  if (i >= 0) arr.splice(i,1);
  else if (arr.length < limit) arr.push(id);
}

function buildImpairmentDesc(impId) {
  // An impairment's description is built ONLY from the specific findings the student actually
  // uncovered — not a static blob that assumes every revealing test was run. Each item that can
  // reveal an impairment may carry an optional `impairmentNote` fragment describing what THAT
  // specific test contributes; if none are defined (or none of the picked items have one), falls
  // back to the impairment's static `desc` for backward compatibility with simpler cases.
  const sources = [
    { picked: state.screeningPicked, items: (typeof SCREENING !== 'undefined' ? SCREENING : []) },
    { picked: state.differentialPicked, items: (typeof DIFFERENTIAL !== 'undefined' ? DIFFERENTIAL : []) },
    { picked: state.impairmentSearchPicked, items: (typeof IMPSEARCH !== 'undefined' ? IMPSEARCH : []) }
  ];
  const notes = [];
  sources.forEach(src => {
    (src.picked || []).forEach(id => {
      const item = src.items.find(x => x.id === id);
      if (item && item.revealsImpairment === impId && item.impairmentNote) notes.push(item.impairmentNote);
    });
  });
  return notes.length > 0 ? notes.join('; ') + '.' : IMPAIRMENTS[impId].desc;
}

function renderImpairments() {
  const revealed = revealedImpairmentIds();
  if (state.impairmentOrder.length === 0) state.impairmentOrder = [...revealed];
  else state.impairmentOrder = state.impairmentOrder.filter(id => revealed.includes(id)).concat(revealed.filter(id => !state.impairmentOrder.includes(id)));
  const maxRank = Math.min((typeof RANK_LIMIT !== 'undefined') ? RANK_LIMIT : 3, revealed.length);
  return `
    <div class="eyebrow">IMPAIRMENT PRIORITY</div>
    <h1 class="stage-title">Rank the Impairments You Found</h1>
    ${renderConsequenceNotes('impairments')}
    <p class="lede">Only impairments you revealed during the objective exam appear here. Drag to reorder, or use the Move up / Move down buttons — the top ${maxRank} will carry forward to treatment, and this order is locked once you continue: ${slotPlanSentence(maxRank)}</p>
    <ul class="imp-drag-list" id="impDragList">
      ${state.impairmentOrder.map((id, idx) => {
        const imp = IMPAIRMENTS[id];
        const isFirst = idx === 0;
        const isLast = idx === state.impairmentOrder.length - 1;
        return `<li class="imp-drag-item" draggable="true" data-id="${id}">
          <span class="imp-rank">${idx < maxRank ? idx+1 : '—'}</span>
          <div style="flex:1;"><div class="imp-name">${imp.name}</div><div class="imp-desc">${buildImpairmentDesc(id)}</div></div>
          <div class="imp-reorder-btns">
            <button type="button" class="btn small secondary" id="moveUp_${id}" ${isFirst ? 'disabled' : ''} onclick="moveImpairment('${id}', -1)" aria-label="Move ${imp.name} up">&#9650;</button>
            <button type="button" class="btn small secondary" id="moveDown_${id}" ${isLast ? 'disabled' : ''} onclick="moveImpairment('${id}', 1)" aria-label="Move ${imp.name} down">&#9660;</button>
          </div>
        </li>`;
      }).join('')}
    </ul>
    <button class="btn" ${revealed.length === 0 ? 'disabled' : ''} onclick="confirmPriorities()">Continue to Treatment Selection</button>
  `;
}

// render() replaces #main's innerHTML wholesale, so the exact button a keyboard user just
// activated is destroyed and recreated — the browser does NOT carry focus across that, it falls
// back to <body>, forcing a keyboard-only user to re-Tab from the top of the page after every
// single pick. This restores focus sensibly after a toggle: back onto the same control if it's
// still focusable (e.g. toggling an exercise choice off again), otherwise onto the next focusable
// control in the same scoped container (e.g. the next tile, once this one locks in as selected),
// falling back to the stage's primary button as a last resort.
function refocusAfterToggle(elId, containerSelector) {
  const el = document.getElementById(elId);
  if (el && !el.disabled) { el.focus(); return; }
  const container = containerSelector ? document.querySelector(containerSelector) : null;
  if (container) {
    const next = container.querySelector('button:not(:disabled)');
    if (next) { next.focus(); return; }
  }
  // Whole category just completed (every tile in it is now disabled) — the next thing a keyboard
  // user needs is almost always the first tile of the section that just unlocked, which (in DOM
  // order) is simply the first still-enabled tile anywhere on the page.
  const anyTile = document.querySelector('#main .tile:not(:disabled)');
  if (anyTile) { anyTile.focus(); return; }
  const primary = document.querySelector('#main .btn:not(.secondary):not(:disabled)');
  if (primary) primary.focus();
}

function moveImpairment(id, dir) {
  const arr = state.impairmentOrder;
  const i = arr.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  render();
  announce(`${IMPAIRMENTS[id].name} moved to position ${j + 1} of ${arr.length}.`);
  // Keep keyboard focus on a still-enabled button near the moved item instead of letting it
  // fall back to <body> once the clicked button re-renders (and possibly becomes disabled at a boundary).
  const upBtn = document.getElementById('moveUp_' + id);
  const downBtn = document.getElementById('moveDown_' + id);
  const preferred = dir < 0 ? upBtn : downBtn;
  const fallback = dir < 0 ? downBtn : upBtn;
  if (preferred && !preferred.disabled) preferred.focus();
  else if (fallback && !fallback.disabled) fallback.focus();
}

function initDragList() {
  const list = document.getElementById('impDragList');
  if (!list) return;
  let dragEl = null;
  list.querySelectorAll('.imp-drag-item').forEach(item => {
    item.addEventListener('dragstart', () => { dragEl = item; item.classList.add('dragging'); });
    item.addEventListener('dragend', () => { item.classList.remove('dragging'); syncOrderFromDom(); render(); });
  });
  list.addEventListener('dragover', (e) => {
    e.preventDefault();
    const after = [...list.querySelectorAll('.imp-drag-item:not(.dragging)')].find(el => e.clientY <= el.getBoundingClientRect().top + el.getBoundingClientRect().height/2);
    if (!dragEl) return;
    if (after) list.insertBefore(dragEl, after); else list.appendChild(dragEl);
  });
}
function syncOrderFromDom() {
  const list = document.getElementById('impDragList');
  if (!list) return;
  state.impairmentOrder = [...list.querySelectorAll('.imp-drag-item')].map(el => el.dataset.id);
}
function confirmPriorities() {
  const maxRank = Math.min((typeof RANK_LIMIT !== 'undefined') ? RANK_LIMIT : 3, state.impairmentOrder.length);
  state.topPriorities = state.impairmentOrder.slice(0, maxRank);
  goTo(7);
}

function slotsNeeded(rank) {
  const plan = (typeof SLOT_PLAN !== 'undefined') ? SLOT_PLAN : [2, 1];
  return plan[rank - 1] || 0;
}

function slotPlanSentence(limitOverride) {
  const plan = (typeof SLOT_PLAN !== 'undefined') ? SLOT_PLAN : [2, 1];
  const limit = limitOverride || ((typeof RANK_LIMIT !== 'undefined') ? RANK_LIMIT : 3);
  const parts = [];
  for (let r = 1; r <= limit; r++) {
    const need = plan[r - 1] || 0;
    parts.push(need === 0
      ? `priority #${r} is not addressed this session`
      : `priority #${r} needs ${need} intervention${need > 1 ? 's' : ''}`);
  }
  return parts.join(', ') + '.';
}

function renderTreatment() {
  const priorities = state.topPriorities || [];
  return `
    <div class="eyebrow">TREATMENT — EXERCISE & DOSAGE</div>
    <h1 class="stage-title">Select Interventions and Prescribe Dosage</h1>
    ${renderConsequenceNotes('treatment')}
    <p class="lede">${slotPlanSentence(priorities.length)} For each slot, pick a listed option or write in your own.</p>
    ${priorities.map((impId, rankIdx) => {
      const rank = rankIdx + 1;
      const imp = IMPAIRMENTS[impId];
      const need = slotsNeeded(rank);
      if (need === 0) {
        return `<div class="impairment-block"><h3>Priority #${rank} — ${imp.name}</h3><div class="priority-tag">Not addressed this session.</div></div>`;
      }
      const options = EXERCISES[impId];
      const slots = state.exerciseSlots[impId] || [];
      const menuChosenIdxs = slots.filter(s => s.type === 'menu').map(s => s.idx);
      const committedOther = slots.find(s => s.type === 'other');
      const showInputRow = state.otherShown[impId] || !!committedOther;
      return `
        <div class="impairment-block" data-imp="${impId}">
          <h3>Priority #${rank} — ${imp.name}</h3>
          <div class="priority-tag">Select ${need} intervention${need>1?'s':''} total — from the list, written in, or a mix (${slots.length} / ${need} filled)</div>
          ${options.map((ex, idx) => {
            const isSel = menuChosenIdxs.includes(idx);
            const full = !isSel && slots.length >= need;
            return `
            <button type="button" class="tile exercise-card ${isSel ? 'selected' : ''}" ${full ? 'disabled' : ''} aria-pressed="${isSel}" onclick="toggleMenuExercise('${impId}', ${idx}, ${need})" id="excard_${impId}_${idx}">
              <div><div class="exercise-name">${ex.name}</div><div class="exercise-detail">${ex.desc}</div></div>
            </button>
          `;
          }).join('')}
          <div class="slot-note">Don't see a fit? Write in your own exercise for one slot:</div>
          ${showInputRow ? `
            <div style="display:flex; gap:8px; align-items:center;">
              <input class="other-input" style="flex:1;" value="${committedOther ? committedOther.text : ''}" placeholder="Describe your exercise...">
              <button class="btn small" onclick="commitOtherExercise('${impId}', this.previousElementSibling.value, ${need})">${committedOther ? 'Update' : 'Set'}</button>
              ${committedOther ? `<button class="btn small secondary" onclick="removeOtherExercise('${impId}')">Remove</button>` : `<button class="btn small secondary" onclick="cancelOtherExercise('${impId}')">Cancel</button>`}
            </div>
            ${!committedOther ? `<div class="slot-note">Not counted as a slot until you click Set.</div>` : ''}
          ` : `<button class="btn small secondary" ${slots.length >= need ? 'disabled' : ''} onclick="addOtherExercise('${impId}')">+ Write in an intervention</button>`}
        </div>
      `;
    }).join('')}
    <div class="panel dim">
      <label for="otherIntInput" style="font-weight:600; display:block; margin-bottom:10px;">Other interventions (manual therapy, modalities, etc.) — optional</label>
      <textarea id="otherIntInput" placeholder="Note anything else you'd include this session..." oninput="state.otherInterventions = this.value; saveProgress();">${state.otherInterventions}</textarea>
    </div>
    ${renderDosageBlocks(priorities)}
    <button class="btn" id="completeCaseBtn" ${!allSlotsFilledAndDosed(priorities) ? 'disabled' : ''} onclick="completeTreatment()">Complete Case</button>
  `;
}

function toggleMenuExercise(impId, idx, need) {
  const slots = state.exerciseSlots[impId] || [];
  const existingIdx = slots.findIndex(s => s.type === 'menu' && s.idx === idx);
  if (existingIdx >= 0) { slots.splice(existingIdx, 1); }
  else if (slots.length < need) { slots.push({ type:'menu', idx }); }
  state.exerciseSlots[impId] = slots;
  render();
  announce(`${slots.length} of ${need} interventions selected for ${IMPAIRMENTS[impId].name}.`);
  refocusAfterToggle('excard_' + impId + '_' + idx, `[data-imp="${impId}"]`);
}
function addOtherExercise(impId) {
  state.otherShown[impId] = true;
  render();
}
function cancelOtherExercise(impId) {
  state.otherShown[impId] = false;
  render();
}
function commitOtherExercise(impId, text, need) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;
  const slots = state.exerciseSlots[impId] || [];
  const existing = slots.find(s => s.type === 'other');
  if (existing) {
    existing.text = trimmed;
  } else if (slots.length < need) {
    slots.push({ type:'other', text: trimmed });
  } else {
    return; // no room — shouldn't normally happen since the button is only shown when a slot is open
  }
  state.exerciseSlots[impId] = slots;
  state.otherShown[impId] = true;
  render();
}
function removeOtherExercise(impId) {
  state.exerciseSlots[impId] = (state.exerciseSlots[impId] || []).filter(s => s.type !== 'other');
  state.otherShown[impId] = false;
  render();
}

function slotLabel(impId, slot) {
  if (slot.type === 'menu') return EXERCISES[impId][slot.idx].name;
  return slot.text || '(write-in exercise — not yet named)';
}

function getSlotDosageType(impId, slot, key) {
  if (slot.type === 'other') {
    return (state.dosage[key] && state.dosage[key].dosageType) || 'resistance';
  }
  const ex = EXERCISES[impId][slot.idx];
  return ex.dosageType || 'resistance';
}

function renderDosageBlocks(priorities) {
  const filled = priorities.filter(id => (state.exerciseSlots[id]||[]).length > 0);
  if (filled.length === 0) return '';
  return `
    <div class="eyebrow" style="margin-top:8px;">DOSAGE & RATIONALE</div>
    ${(typeof DOSAGE_NOTE !== 'undefined' && DOSAGE_NOTE) ? `<div class="note" style="margin:0 0 12px 0;">${DOSAGE_NOTE}</div>` : ''}
    ${filled.map(impId => (state.exerciseSlots[impId]||[]).map((slot, slotIdx) => {
      const key = impId + '_' + slotIdx;
      const d = state.dosage[key] || {};
      const isWriteIn = slot.type === 'other';
      const dosageType = getSlotDosageType(impId, slot, key);
      const isHold = dosageType === 'hold';
      const isMobilization = dosageType === 'mobilization';
      const isActivity = dosageType === 'activity';
      const isResistance = !isHold && !isMobilization && !isActivity;

      const typeSelector = isWriteIn ? `
        <div class="dosage-field">
          <label for="dosagetype_${key}">Intervention type</label>
          <select id="dosagetype_${key}" onchange="saveDosageField('${key}','dosageType',this.value); render();">
            <option value="resistance" ${isResistance ? 'selected' : ''}>Resistance / strengthening</option>
            <option value="hold" ${isHold ? 'selected' : ''}>Stretch / hold-based</option>
            <option value="mobilization" ${isMobilization ? 'selected' : ''}>Manual therapy / mobilization</option>
            <option value="activity" ${isActivity ? 'selected' : ''}>Functional / activity-based (gait, transfers, education — no structured dose)</option>
          </select>
        </div>
      ` : '';

      const doseFields = isActivity ? `
        <div class="dosage-field" style="flex:1 1 100%;"><label for="details_${key}">Session details</label><input type="text" id="details_${key}" placeholder="e.g. 10 min NWB crutch gait, level surface, standby assist, verbal cueing" value="${d.details||''}" style="width:100%;" oninput="saveDosageField('${key}','details',this.value)"></div>
      ` : isMobilization ? `
        <div class="dosage-field"><label for="sets_${key}">Sets</label><input type="number" id="sets_${key}" min="1" value="${d.sets||''}" style="width:70px;" oninput="saveDosageField('${key}','sets',this.value)"></div>
        <div class="dosage-field"><label for="holdtime_${key}">Application Time</label><input type="number" id="holdtime_${key}" min="1" value="${d.holdtime||''}" style="width:70px;" oninput="saveDosageField('${key}','holdtime',this.value)"></div>
        <div class="dosage-field"><label for="holdunit_${key}">Unit</label>
          <select id="holdunit_${key}" onchange="saveDosageField('${key}','holdunit',this.value)">
            <option ${(d.holdunit==='sec'||!d.holdunit)?'selected':''}>sec</option>
            <option ${d.holdunit==='min'?'selected':''}>min</option>
          </select>
        </div>
        <div class="dosage-field"><label for="mobgrade_${key}">Grade</label>
          <select id="mobgrade_${key}" onchange="saveDosageField('${key}','mobgrade',this.value)">
            <option value="" ${!d.mobgrade?'selected':''}>—</option>
            <option ${d.mobgrade==='I'?'selected':''}>I</option>
            <option ${d.mobgrade==='II'?'selected':''}>II</option>
            <option ${d.mobgrade==='III'?'selected':''}>III</option>
            <option ${d.mobgrade==='IV'?'selected':''}>IV</option>
            <option ${d.mobgrade==='V'?'selected':''}>V</option>
          </select>
        </div>
      ` : isHold ? `
        <div class="dosage-field"><label for="sets_${key}">Sets</label><input type="number" id="sets_${key}" min="1" value="${d.sets||''}" style="width:70px;" oninput="saveDosageField('${key}','sets',this.value)"></div>
        <div class="dosage-field"><label for="holdtime_${key}">Hold Time</label><input type="number" id="holdtime_${key}" min="1" value="${d.holdtime||''}" style="width:70px;" oninput="saveDosageField('${key}','holdtime',this.value)"></div>
        <div class="dosage-field"><label for="holdunit_${key}">Unit</label>
          <select id="holdunit_${key}" onchange="saveDosageField('${key}','holdunit',this.value)">
            <option ${(d.holdunit==='sec'||!d.holdunit)?'selected':''}>sec</option>
            <option ${d.holdunit==='min'?'selected':''}>min</option>
          </select>
        </div>
      ` : `
        <div class="dosage-field"><label for="sets_${key}">Sets</label><input type="number" id="sets_${key}" min="1" value="${d.sets||''}" style="width:70px;" oninput="saveDosageField('${key}','sets',this.value)"></div>
        <div class="dosage-field"><label for="reps_${key}">Reps</label><input type="number" id="reps_${key}" min="1" value="${d.reps||''}" style="width:70px;" oninput="saveDosageField('${key}','reps',this.value)"></div>
        <div class="dosage-field"><label for="loadtype_${key}">Load type</label>
          <select id="loadtype_${key}" onchange="saveDosageField('${key}','loadtype',this.value)">
            <option ${d.loadtype==='Absolute'?'selected':''}>Absolute</option>
            <option ${d.loadtype==='%1RM'?'selected':''}>%1RM</option>
            <option ${d.loadtype==='RIR'?'selected':''}>RIR</option>
            <option ${d.loadtype==='RPE'?'selected':''}>RPE</option>
          </select>
        </div>
        <div class="dosage-field"><label for="loadval_${key}">Load value</label><input type="text" id="loadval_${key}" placeholder="${(typeof LOAD_PLACEHOLDER !== 'undefined' && LOAD_PLACEHOLDER) || 'e.g. 3 lb or RPE 6'}" value="${d.loadval||''}" style="width:120px;" oninput="saveDosageField('${key}','loadval',this.value)"></div>
      `;

      return `
        <div class="panel">
          <div style="font-weight:600; margin-bottom:2px;">${slotLabel(impId, slot)}</div>
          <div style="color:var(--ink-soft); font-size:13px; margin-bottom:12px;">Addressing: ${IMPAIRMENTS[impId].name}</div>
          <div class="dosage-row">
            ${typeSelector}
            ${doseFields}
          </div>
          <label for="rationale_${key}" class="sr-only">Rationale for ${slotLabel(impId, slot)}</label>
          <textarea id="rationale_${key}" placeholder="Why this exercise, at this dosage, for this patient right now?" oninput="saveDosageField('${key}','rationale',this.value)">${d.rationale||''}</textarea>
        </div>
      `;
    }).join('')).join('')}
  `;
}
function saveDosageField(key, field, value) {
  if (!state.dosage[key]) state.dosage[key] = {};
  state.dosage[key][field] = value;
  updateCompleteBtn();
  saveProgress();
}
function updateCompleteBtn() {
  const btn = document.getElementById('completeCaseBtn');
  if (!btn) return;
  btn.disabled = !allSlotsFilledAndDosed(state.topPriorities || []);
}

function allSlotsFilledAndDosed(priorities) {
  for (const impId of priorities) {
    const rank = priorities.indexOf(impId) + 1;
    const need = slotsNeeded(rank);
    const slots = state.exerciseSlots[impId] || [];
    if (slots.length !== need) return false;
    for (let i = 0; i < slots.length; i++) {
      const key = impId + '_' + i;
      const d = state.dosage[key];
      if (!d || !d.rationale) return false;
      const dosageType = getSlotDosageType(impId, slots[i], key);
      if (dosageType === 'activity') {
        if (!d.details) return false;
      } else if (dosageType === 'hold') {
        if (!d.sets || !d.holdtime) return false;
      } else if (dosageType === 'mobilization') {
        if (!d.sets || !d.holdtime || !d.mobgrade) return false;
      } else {
        if (!d.sets || !d.reps || !d.loadval) return false;
      }
    }
  }
  return true;
}

function completeTreatment() {
  const el = document.getElementById('otherIntInput');
  if (el) state.otherInterventions = el.value;
  goTo(stageIndex('treatment') + 1);
}

function renderDischarge() {
  const locked = state.dischargeLocked;
  const title = (typeof DISCHARGE_TITLE !== 'undefined' && DISCHARGE_TITLE) || 'Progression & Discharge';
  const q = (typeof DISCHARGE_QUESTION !== 'undefined' && DISCHARGE_QUESTION) || 'What is your discharge recommendation?';
  const pq = (typeof DISCHARGE_PROMPT !== 'undefined' && DISCHARGE_PROMPT) || 'What would need to change for this plan to change?';
  const DISCHARGE_WHY_PROMPT = (typeof DISCHARGE_WHY !== 'undefined' && DISCHARGE_WHY) || '';
  return `
    <div class="eyebrow">PROGRESSION &amp; DISCHARGE</div>
    <h1 class="stage-title">${title}</h1>
    ${renderConsequenceNotes('discharge')}
    <p class="lede">${q}${locked ? ' Your selection is locked in.' : ' Choose one. Once you continue, your answer is locked in.'}</p>
    <div class="tile-grid" style="grid-template-columns:1fr;" data-cat="discharge">
      ${DISCHARGE_OPTIONS.map(o => {
        const isSel = state.dischargePick === o.id;
        return `<button class="tile ${isSel ? 'selected' : ''}" ${locked ? 'disabled' : `onclick="pickDischarge('${o.id}')"`} aria-pressed="${isSel}" id="discharge_${o.id}">${o.name}${o.desc ? `<span class="category-label" style="margin:3px 0 0 0;">${o.desc}</span>` : ''}</button>`;
      }).join('')}
    </div>
    ${DISCHARGE_WHY_PROMPT ? `<div class="panel" style="margin-top:18px;">
      <label for="dischargeWhyInput" style="font-weight:600; display:block; margin-bottom:10px;">${DISCHARGE_WHY_PROMPT} (minimum 10 words)</label>
      <textarea id="dischargeWhyInput" placeholder="Type your reasoning here..." ${locked ? 'readonly' : ''} oninput="state.dischargeWhy = this.value; checkDischargeReady(); saveProgress();">${state.dischargeWhy}</textarea>
    </div>` : ''}
    <div class="panel" style="margin-top:18px;">
      <label for="dischargeInput" style="font-weight:600; display:block; margin-bottom:10px;">${pq} (minimum 10 words)</label>
      <textarea id="dischargeInput" placeholder="Type your reasoning here..." ${locked ? 'readonly' : ''} oninput="state.dischargeRationale = this.value; checkDischargeReady(); saveProgress();">${state.dischargeRationale}</textarea>
    </div>
    <button class="btn" id="dischargeContinueBtn" disabled onclick="state.dischargeLocked = true; state.dischargeRationale = document.getElementById('dischargeInput').value; const w = document.getElementById('dischargeWhyInput'); if (w) state.dischargeWhy = w.value; goTo(stageIndex('summary'));">Continue to Case Summary</button>
    <div class="note">${locked ? 'Your selection and response are locked in.' : "You won't be able to change your answer once you move on to the next page."}</div>
  `;
}
function pickDischarge(id) { state.dischargePick = id; render(); refocusAfterToggle('discharge_' + id, '[data-cat="discharge"]'); }
function checkDischargeReady() {
  const btn = document.getElementById('dischargeContinueBtn');
  const ta = document.getElementById('dischargeInput');
  if (!btn || !ta) return;
  const w = document.getElementById('dischargeWhyInput');
  const wasDisabled = btn.disabled;
  btn.disabled = !(state.dischargePick && wordCount(ta.value) >= 10 && (!w || wordCount(w.value) >= 10));
  if (wasDisabled && !btn.disabled) announce('The Continue button is now available.');
}
function renderDischargeSummary() {
  if (!HAS_DISCHARGE) return '';
  const o = DISCHARGE_OPTIONS.find(x => x.id === state.dischargePick);
  const pq = (typeof DISCHARGE_PROMPT !== 'undefined' && DISCHARGE_PROMPT) || 'What would need to change for this plan to change?';
  return `
    <h1 class="stage-title" style="font-size:19px; margin-top:26px;">Progression &amp; Discharge</h1>
    <div class="panel">
      ${o ? `<div class="feedback-item">${TIER_DOT[o.tier]}<span><strong>Your recommendation:</strong> ${o.name} — <em>${TIER_LABEL[o.tier]}</em></span></div>
      <div style="font-size:13.3px; margin-top:8px;">${o.reveal}</div>` : '<div>No recommendation selected.</div>'}
      ${(typeof DISCHARGE_WHY !== 'undefined' && DISCHARGE_WHY) ? `<div style="font-size:13px; color:var(--ink-soft); margin-top:14px; margin-bottom:4px;">${DISCHARGE_WHY}</div><div style="font-size:13.5px;">${escapeHtml(state.dischargeWhy || '')}</div>` : ''}
      <div style="font-size:13px; color:var(--ink-soft); margin-top:14px; margin-bottom:4px;">${pq}</div>
      <div style="font-size:13.5px;">${escapeHtml(state.dischargeRationale || '')}</div>
    </div>
    <p class="lede">Your written response is not scored — it's a focus of our large-group debrief.</p>
  `;
}

// ---------- Decision stages (optional, DECISION_STAGES) ----------
function decisionPicked(partId) {
  if (!state.decisionPicks[partId]) state.decisionPicks[partId] = [];
  return state.decisionPicks[partId];
}
function decisionPartComplete(part) { return decisionPicked(part.id).length >= part.limit; }
function toggleDecision(stageId, partId, optId) {
  const stage = DECISION_LIST.find(d => d.id === stageId);
  if (!stage || state.decisionLocked[stageId]) return;
  const part = stage.parts.find(p => p.id === partId);
  const arr = decisionPicked(partId);
  const i = arr.indexOf(optId);
  if (i >= 0) arr.splice(i, 1);
  else if (part.limit === 1) { arr.length = 0; arr.push(optId); }
  else if (arr.length < part.limit) arr.push(optId);
  render();
  announce(`${arr.length} of ${part.limit} selected.`);
  refocusAfterToggle('decision_' + stageId + '_' + partId + '_' + optId, `[data-part="${partId}"]`);
}
function continueDecision(stageId) {
  state.decisionLocked[stageId] = true;
  goTo(stageIndex('decision:' + stageId) + 1);
}
function renderDecisionStage(stage) {
  const locked = !!state.decisionLocked[stage.id];
  const parts = stage.parts || [];
  const allDone = parts.every(decisionPartComplete);
  const nextLabel = STAGES[stageIndex('decision:' + stage.id) + 1] || 'Next';
  return `
    <div class="eyebrow">${stage.eyebrow || (stage.label || stage.title).toUpperCase()}</div>
    <h1 class="stage-title">${stage.title}</h1>
    ${stage.intro ? `<p class="lede">${stage.intro}${locked ? ' Your selections are locked in.' : ''}</p>` : ''}
    ${renderConsequenceNotes('decision:' + stage.id)}
    ${parts.map((part, i) => {
      const unlocked = locked || i === 0 || decisionPartComplete(parts[i - 1]);
      const picked = decisionPicked(part.id);
      if (!unlocked) {
        return `<div class="obj-category obj-category-locked"><h3>${part.heading || ''}</h3><div class="locked-message">&#128274; Complete the part above to unlock this one.</div></div>`;
      }
      return `
        <div class="obj-category" data-part="${part.id}">
          ${part.heading ? `<h3>${part.heading}</h3>` : ''}
          ${renderConsequenceNotes('decision:' + stage.id, part.id)}
          ${part.context ? `<div class="panel dim decision-context">${part.context}</div>` : ''}
          <div class="cat-sub">${part.instruction || ''} <span class="counter"><strong>${picked.length} / ${part.limit}</strong></span></div>
          <div class="tile-grid" style="grid-template-columns:1fr;">
            ${part.options.map(o => {
              const isSel = picked.includes(o.id);
              const full = part.limit > 1 && picked.length >= part.limit && !isSel;
              const inert = locked || full;
              return `<button class="tile ${isSel ? 'selected' : ''}" ${inert ? 'disabled' : `onclick="toggleDecision('${stage.id}','${part.id}','${o.id}')"`} aria-pressed="${isSel}" ${full && !locked ? `title="Selection limit of ${part.limit} reached"` : ''} id="decision_${stage.id}_${part.id}_${o.id}">
                ${o.name ? `<span style="display:block;">${o.name}</span>` : ''}${o.desc ? `<span class="category-label" style="margin:3px 0 0 0; font-weight:400;">${o.desc}</span>` : ''}
              </button>`;
            }).join('')}
          </div>
        </div>`;
    }).join('')}
    <button class="btn" ${allDone ? '' : 'disabled'} onclick="continueDecision('${stage.id}')">Continue to ${nextLabel}</button>
    <div class="note">${locked ? 'Your selections are locked in.' : "You can change your picks until you continue. After that they're locked in."}</div>
  `;
}
function renderDecisionSummary() {
  if (!DECISION_LIST.length) return '';
  return DECISION_LIST.map(stage => `
    <h1 class="stage-title" style="font-size:19px; margin-top:26px;">${stage.summaryTitle || stage.title}</h1>
    ${(stage.parts || []).map(part => `
      <div class="panel">
        <div style="font-weight:600; margin-bottom:8px;">${part.summaryLabel || part.heading || stage.title}</div>
        ${decisionPicked(part.id).map(id => {
          const o = part.options.find(x => x.id === id);
          if (!o) return '';
          const t = resolveTier(o);
          return `<div class="feedback-item" style="flex-direction:column; gap:4px;">
            <div style="display:flex; gap:10px;">${TIER_DOT[t]}<span>${o.name} — <em>${TIER_LABEL[t]}</em></span></div>
            ${o.reveal ? `<div style="font-size:13px; color:var(--ink-soft); margin-left:20px;">${o.reveal}</div>` : ''}
            ${o.conditionalTier ? `<div style="font-size:12px; color:var(--ink-soft); margin-left:20px;">${o.conditionalTier.explanation}</div>` : ''}
          </div>`;
        }).join('') || '<div>No selections.</div>'}
      </div>
    `).join('')}
  `).join('');
}

// ---------- Carried-forward consequences (optional, CONSEQUENCES) ----------
function triggeredConsequences() {
  return CONSEQUENCE_LIST.filter(c => (c.trigger || []).some(id => wasItemSelected(id)));
}
function renderConsequenceNotes(stageKey, partId) {
  const notes = triggeredConsequences().filter(c => {
    const key = (c.stage === 'impairments' || c.stage === 'treatment' || c.stage === 'discharge') ? c.stage : 'decision:' + c.stage;
    return key === stageKey && ((partId || null) === (c.part || null));
  });
  if (!notes.length) return '';
  return notes.map(c => `<div class="panel carry-panel"><div class="carry-label">Carried forward from earlier in the case</div>${c.text}</div>`).join('');
}
function itemNameById(id) {
  const pools = [SUBJ_QUESTIONS, SCREENING, (typeof DIFFERENTIAL !== 'undefined' ? DIFFERENTIAL : []), IMPSEARCH, (HAS_DISCHARGE ? DISCHARGE_OPTIONS : [])];
  DECISION_LIST.forEach(d => (d.parts || []).forEach(p => pools.push(p.options)));
  for (const pool of pools) { const it = pool.find(x => x.id === id); if (it) return it.q || it.name; }
  return id;
}
function renderConsequenceSummary() {
  const hits = triggeredConsequences();
  if (!hits.length) return '';
  return `
    <h1 class="stage-title" style="font-size:19px; margin-top:26px;">How Earlier Choices Carried Forward</h1>
    <div class="panel">
      ${hits.map(c => {
        const causes = (c.trigger || []).filter(id => wasItemSelected(id)).map(itemNameById);
        return `<div class="feedback-item" style="flex-direction:column; gap:4px;">
          <div><strong>Because you chose:</strong> ${causes.map(x => /^[“"]/.test(x) ? x : '“' + x + '”').join('; ')}</div>
          <div style="font-size:13.3px;">${c.summary || c.text}</div>
        </div>`;
      }).join('')}
    </div>
  `;
}

function wasItemSelected(id) {
  return state.subjPicked.includes(id) ||
    state.screeningPicked.includes(id) ||
    (state.differentialPicked || []).includes(id) ||
    state.impairmentSearchPicked.includes(id) ||
    (state.dischargePick === id) ||
    Object.values(state.decisionPicks || {}).some(arr => (arr || []).includes(id));
}

function resolveTier(item) {
  if (item.conditionalTier) {
    const count = item.conditionalTier.dependsOn.filter(id => wasItemSelected(id)).length;
    const tiers = item.conditionalTier.tiers;
    return (tiers[count] !== undefined) ? tiers[count] : (tiers[Object.keys(tiers).length - 1] || 'yellow');
  }
  return item.tier;
}

function tierFeedbackBlock(label, picked, items) {
  return `
    <div class="panel">
      <div style="font-weight:600; margin-bottom:8px;">${label}</div>
      ${picked.map(id => {
        const it = items.find(x => x.id === id);
        const label2 = it.name || it.q;
        const resolvedTier = resolveTier(it);
        const conditionNote = it.conditionalTier ? `<div style="font-size:12px; color:var(--ink-soft); margin-top:2px; margin-left:20px;">${it.conditionalTier.explanation}</div>` : '';
        return `<div class="feedback-item">${TIER_DOT[resolvedTier]}<span>${label2} — <em>${TIER_LABEL[resolvedTier]}</em></span></div>${conditionNote}`;
      }).join('')}
    </div>
  `;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderTakeawaysBlock() {
  if (typeof CASE_TAKEAWAYS === 'undefined' || !CASE_TAKEAWAYS || CASE_TAKEAWAYS.length === 0) return '';
  const title = (typeof CASE_TAKEAWAYS_TITLE !== 'undefined' && CASE_TAKEAWAYS_TITLE) ? CASE_TAKEAWAYS_TITLE : 'Key Takeaways';
  const items = CASE_TAKEAWAYS.map(t => {
    if (t && typeof t === 'object') {
      const heading = t.heading ? `<strong>${escapeHtml(t.heading)}:</strong> ` : '';
      const body = t.body ? escapeHtml(t.body) : '';
      return `<li>${heading}${body}</li>`;
    }
    return `<li>${escapeHtml(t)}</li>`;
  }).join('');
  return `
    <div class="panel takeaways-panel">
      <h3 style="margin-top:0;">${escapeHtml(title)}</h3>
      <ol style="padding-left:20px; margin:0;">
        ${items}
      </ol>
    </div>
  `;
}

function renderSummary() {
  const priorities = state.topPriorities || [];
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return `
    <div class="cert-header">
      <div class="cert-eyebrow">CASE COMPLETION RECORD</div>
      <h1>${CASE_NUMBER}: ${CASE_TITLE}</h1>
      <div class="cert-meta-row">
        <div class="cert-meta-item">
          <div class="cert-meta-label">Group Members</div>
          <div class="cert-meta-value" id="certGroupNameLive">${state.groupName || '\u2014'}</div>
        </div>
        <div class="cert-meta-item">
          <div class="cert-meta-label">Date Completed</div>
          <div class="cert-meta-value">${today}</div>
        </div>
      </div>
    </div>

    <div class="cert-field">
      <div class="cert-field-label">Edit group members (updates the record above)</div>
      <input type="text" id="groupNameInputSummary" value="${state.groupName}" placeholder="Enter group member names" oninput="state.groupName = this.value; document.getElementById('certGroupNameLive').textContent = this.value || '\u2014'; saveProgress();">
    </div>

    ${renderTakeawaysBlock()}

    <h1 class="stage-title" style="font-size:19px;">Subjective &amp; Objective — Choice Quality</h1>
    <p class="lede">Each item you selected is now revealed as green (strong), yellow (acceptable, not optimal), or red (not well advised).</p>
    ${tierFeedbackBlock('Subjective Questions', state.subjPicked, SUBJ_QUESTIONS)}
    ${tierFeedbackBlock(SCREEN_SECTION_TITLE, state.screeningPicked, SCREENING)}
    ${(typeof DIFFERENTIAL !== 'undefined' && DIFFERENTIAL.length > 0) ? tierFeedbackBlock('Differential Diagnosis Assessments', state.differentialPicked, DIFFERENTIAL) : ''}
    ${tierFeedbackBlock(IMPSEARCH_SECTION_TITLE, state.impairmentSearchPicked, IMPSEARCH)}

    <h1 class="stage-title" style="font-size:19px; margin-top:26px;">Impairment Prioritization</h1>
    <div class="panel">
      ${priorities.map((id, i) => {
        const imp = IMPAIRMENTS[id];
        const dot = imp.tier ? TIER_DOT[imp.tier] : '';
        const tierLabel = imp.tier ? ` — <em>${TIER_LABEL[imp.tier]}</em>` : '';
        return `<div class="feedback-item">${dot}<span><strong>Priority #${i+1}:</strong> ${imp.name}${tierLabel}</span></div>`;
      }).join('') || '<div class="summary-row"><span>No impairments prioritized</span><span>—</span></div>'}
    </div>
    <p class="lede">Tiers for your prioritized impairments are shown here for reference — we'll discuss the reasoning behind your ranking together in the debrief.${(typeof IDEAL_RANKING_NOTE !== 'undefined' && IDEAL_RANKING_NOTE) ? ' ' + IDEAL_RANKING_NOTE : ''}</p>

    <h1 class="stage-title" style="font-size:19px; margin-top:26px;">Intervention Selection &amp; Dosage</h1>
    <div class="panel">
      ${priorities.filter(id => (state.exerciseSlots[id]||[]).length > 0).map(impId => (state.exerciseSlots[impId]||[]).map((slot, slotIdx) => {
        const key = impId + '_' + slotIdx;
        const d = state.dosage[key] || {};
        const tierInfo = slot.type === 'menu' ? `${TIER_DOT[EXERCISES[impId][slot.idx].tier]} <em>${TIER_LABEL[EXERCISES[impId][slot.idx].tier]}</em>` : '<em>Custom write-in — discuss in debrief</em>';
        const revealText = slot.type === 'menu' ? EXERCISES[impId][slot.idx].reveal : '';
        const dosageType = getSlotDosageType(impId, slot, key);
        const doseText = dosageType === 'activity'
          ? `${d.details||'—'}`
          : dosageType === 'hold'
          ? `${d.sets||'—'} sets × ${d.holdtime||'—'} ${d.holdunit||'sec'} hold`
          : dosageType === 'mobilization'
          ? `${d.sets||'—'} sets × ${d.holdtime||'—'} ${d.holdunit||'sec'}, Grade ${d.mobgrade||'—'}`
          : `${d.sets||'—'} sets × ${d.reps||'—'} reps, ${d.loadtype||'Absolute'} ${d.loadval||''}`;
        return `<div style="margin-bottom:16px; padding-bottom:16px; border-bottom:1px solid var(--line);">
          <div style="font-weight:600;">${slotLabel(impId, slot)}</div>
          <div style="font-size:13px; color:var(--ink-soft); margin-bottom:6px;">For: ${IMPAIRMENTS[impId].name} — ${tierInfo}</div>
          ${revealText ? `<div style="font-size:13.3px; margin-bottom:6px;">${revealText}</div>` : ''}
          <div style="font-size:13.5px;">Dosage: ${doseText}</div>
          <div style="font-size:13.5px; margin-top:4px; color:var(--ink-soft);">${d.rationale||''}</div>
        </div>`;
      }).join('')).join('') || '<div>No interventions selected.</div>'}
      ${state.otherInterventions ? `<div style="margin-top:10px;"><strong>Other interventions:</strong> ${state.otherInterventions}</div>` : ''}
    </div>
    <p class="lede">This section is not scored against a tier system — it's the main focus of our large-group debrief.</p>

    ${renderDecisionSummary()}

    ${renderDischargeSummary()}

    ${renderConsequenceSummary()}

    <div id="printBar">
      <button class="btn" onclick="clearSavedProgress(); window.print();">Download / Print Certificate</button>
      <button class="btn secondary" onclick="location.reload()">Restart Case</button>
    </div>
  `;
}

function saveAndGo(inputId, key, nextStage) { state[key] = document.getElementById(inputId).value; goTo(nextStage); }
function caseRefContentHtml() {
  const img = (typeof CASE_IMAGE !== 'undefined' && CASE_IMAGE)
    ? `<img src="${CASE_IMAGE}" alt="${(typeof CASE_IMAGE_ALT !== 'undefined' && CASE_IMAGE_ALT) || ''}" style="width:100%; margin-bottom:10px; display:block; border:1px solid var(--line);">`
    : '';
  const scene = (typeof CASE_SCENE !== 'undefined' && CASE_SCENE) ? `<p style="font-style:italic; font-size:12.5px; color:var(--ink-soft); margin:0 0 12px 0;">${CASE_SCENE}</p>` : '';
  const patientRows = (typeof PATIENT_INFO !== 'undefined' ? PATIENT_INFO : [])
    .map(p => `<p style="margin:0 0 8px 0; font-size:12.5px;"><strong>${p.label}:</strong> ${p.value}</p>`).join('');
  const chart = (HAS_CHART && state.chartOpened.length)
    ? `<div style="border-top:1px solid var(--line); margin-top:12px; padding-top:10px;"><div style="font-weight:600; font-size:12px; color:var(--teal); margin-bottom:6px;">${(typeof CHART_REVIEW_TITLE !== 'undefined' && CHART_REVIEW_TITLE) || 'Chart Review'}</div>${CHART_REVIEW.filter(c => state.chartOpened.includes(c.id)).map(c => `<p style="margin:0 0 8px 0; font-size:12.5px;"><strong>${c.name}:</strong> ${c.result}</p>`).join('')}</div>`
    : '';
  return `${img}${scene}<div>${patientRows}</div>${chart}`;
}
function refreshCaseRef() {
  const body = document.getElementById('caseRefBody');
  if (body) body.innerHTML = caseRefContentHtml();
}

function ensureCaseRefSidebar() {
  if (document.getElementById('caseRefSidebar')) return;
  const appEl = document.querySelector('.app');
  if (!appEl) return;
  const aside = document.createElement('aside');
  aside.className = 'case-ref-sidebar';
  aside.id = 'caseRefSidebar';
  aside.innerHTML = `
    <div class="case-ref-header" onclick="toggleCaseRef()">
      <span class="case-ref-title-text">Case Reference</span>
      <span class="case-ref-chevron">&#9656;</span>
    </div>
    <div class="case-ref-body" id="caseRefBody">${caseRefContentHtml()}</div>
  `;
  appEl.appendChild(aside);
}
function toggleCaseRef() {
  const appEl = document.querySelector('.app');
  if (appEl) appEl.classList.toggle('ref-collapsed');
}
function updateCaseRefVisibility() {
  const appEl = document.querySelector('.app');
  if (!appEl) return;
  const showCaseRef = current >= 2; // hidden on Welcome (0) and Case Intro (1); shown from Subjective: Reflect onward
  appEl.classList.toggle('has-case-ref', showCaseRef);
}

function ensureLiveRegion() {
  if (document.getElementById('liveRegion')) return;
  const region = document.createElement('div');
  region.id = 'liveRegion';
  region.className = 'sr-only';
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('role', 'status');
  document.body.appendChild(region);
}
// Announces a status update to screen-reader users (selection counts, a section unlocking, a
// Continue button becoming available, an incorrect access code, etc.) without any visible UI change
// for sighted/mouse users — the region itself is visually hidden via .sr-only.
function announce(msg) {
  const region = document.getElementById('liveRegion');
  if (!region) return;
  region.textContent = '';
  // Re-set on a timeout so repeating the same message back-to-back is still announced
  // (screen readers only fire on a text-content *change*, so an identical string needs the clear-then-set).
  setTimeout(() => { region.textContent = msg; }, 50);
}

function ensureMobileSidebarControls() {
  if (document.getElementById('sidebarToggleBtn')) return;
  const appEl = document.querySelector('.app');
  if (!appEl) return;
  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'sidebar-toggle';
  toggleBtn.id = 'sidebarToggleBtn';
  toggleBtn.setAttribute('aria-label', 'Show case navigation');
  toggleBtn.innerHTML = '&#9776;'; // hamburger icon
  toggleBtn.onclick = toggleSidebar;
  const backdrop = document.createElement('div');
  backdrop.className = 'sidebar-backdrop';
  backdrop.id = 'sidebarBackdrop';
  backdrop.onclick = closeSidebar;
  appEl.prepend(backdrop);
  appEl.prepend(toggleBtn);
}
function toggleSidebar() {
  const appEl = document.querySelector('.app');
  if (appEl) appEl.classList.toggle('sidebar-open');
}
function closeSidebar() {
  const appEl = document.querySelector('.app');
  if (appEl) appEl.classList.remove('sidebar-open');
}

function renderCredit() {
  const creditEl = document.querySelector('.author-credit');
  if (!creditEl) return;
  creditEl.textContent = '';
  if (typeof GUEST_CREDIT !== 'undefined' && GUEST_CREDIT) {
    const guestLine = document.createElement('div');
    guestLine.textContent = GUEST_CREDIT;
    creditEl.appendChild(guestLine);
  }
  const authorLine = document.createElement('div');
  authorLine.textContent = AUTHOR_CREDIT;
  creditEl.appendChild(authorLine);
}

function initShell() {
  document.getElementById('sidebarTitle').textContent = COURSE_TITLE;
  document.getElementById('sidebarCaseTitle').innerHTML = CASE_NUMBER + '<br>' + CASE_TITLE;
  renderCredit();
  document.title = CASE_NUMBER + ': ' + CASE_TITLE;
  ensureCaseRefSidebar();
  ensureMobileSidebarControls();
  ensureLiveRegion();
}

function bootCase() {
  if (loadSavedProgress()) {
    renderResumePrompt();
  } else {
    initShell();
    render();
    focusStageHeading();
  }
}

const PASSWORD_STORAGE_KEY = 'casePasswordOK::' + CASE_NUMBER + '::' + CASE_TITLE;

function passwordGateRequired() {
  return typeof CASE_PASSWORD !== 'undefined' && CASE_PASSWORD;
}
function passwordAlreadyUnlocked() {
  try { return sessionStorage.getItem(PASSWORD_STORAGE_KEY) === 'ok'; } catch (e) { return false; }
}
function renderPasswordGate(showError) {
  document.title = CASE_NUMBER + ': Access Required';
  document.body.innerHTML = `
    <div style="max-width:420px; margin:80px auto; padding:0 20px;">
      <div class="eyebrow">${CASE_NUMBER}</div>
      <h1 class="stage-title">Enter Access Code</h1>
      <p class="lede">Ask your instructor for this session's access code.</p>
      <div class="panel">
        <input type="password" id="casePasswordInput" placeholder="Access code" style="font-size:15px; padding:10px 12px; width:100%; box-sizing:border-box; border:1px solid var(--line);" onkeydown="if(event.key==='Enter') attemptPasswordUnlock();">
        <button class="btn" style="margin-top:12px;" onclick="attemptPasswordUnlock()">Unlock</button>
        ${showError ? '<div class="note" role="alert" style="color:var(--red); margin-top:10px;">Incorrect code — try again.</div>' : ''}
      </div>
    </div>
  `;
  document.getElementById('casePasswordInput').focus();
}
function attemptPasswordUnlock() {
  const val = document.getElementById('casePasswordInput').value;
  if (val === CASE_PASSWORD) {
    try { sessionStorage.setItem(PASSWORD_STORAGE_KEY, 'ok'); } catch (e) { /* ignore */ }
    document.body.innerHTML = `
      <div class="app">
        <nav class="sidebar">
          <div class="sidebar-title" id="sidebarTitle"></div>
          <div class="sidebar-case" id="sidebarCaseTitle"></div>
          <ul class="stage-list" id="stageList"></ul>
        </nav>
        <main class="main" id="main"></main>
      </div>
      <div class="author-credit"></div>
    `;
    bootCase();
  } else {
    renderPasswordGate(true);
  }
}

if (passwordGateRequired() && !passwordAlreadyUnlocked()) {
  renderPasswordGate(false);
} else {
  bootCase();
}
