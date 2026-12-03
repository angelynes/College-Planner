/* UC San Diego degree audit reader (TritonLink "My Audit" / TSS), no AI.
 *
 * Works best on the PDF the student saves from TritonLink (Print -> Save as PDF), where every
 * piece of text comes with its position. Indentation tells headings, sub-requirements and details
 * apart. Pasted text has no positions, so a simpler pattern-only fallback is used for it.
 *
 * parseAudit({ items: [{ page, x, y, str }] })   // from pdf.js getTextContent()
 * parseAudit({ text: '...' })                     // pasted text
 * -> { audit, plan }
 *    audit: requirement tree for the "Degree audit" page (no name or student number is kept)
 *    plan:  { degree, college, studentType, firstTerm, totalRequired, courses[] } for the planner
 */
(function (root) {
  'use strict';

  const TERM_RE = /^(FA|WI|SP|S1|S2|S3|SU|SS)(\d{2})$/;
  const SEASON = { FA: 'Fall', WI: 'Winter', SP: 'Spring', S1: 'Summer', S2: 'Summer', S3: 'Summer', SU: 'Summer', SS: 'Summer' };
  const COURSE_LINE = /^(FA|WI|SP|S1|S2|S3|SU|SS)(\d{2})\s+(.+?)\s+(\d{1,3}\.\d{2})\s+(\S+)\s*(.*)$/;
  const NOTE_LINE = /^(?:[A-Z][A-Z .&]{1,20}):\s*\S/;          // "SMONICA: ECON 1", "SUBBED FOR: ECON-004"
  const LIST_CONT = /^(?:[A-Z*]{1,6}-\s*\S|\*{3,})/;               // "MUS- 015, 017 ..." continuation of a course list
  const NUMBERED = /^(\d{1,2}|OR)\)\s*(.*)$/;

  /* ---------- turn PDF items into positioned lines ---------- */
  function linesFromItems(items) {
    const its = items.filter(i => i.str && i.str.trim()).map(i => ({ page: i.page, x: i.x, y: i.y, w: i.w, str: i.str }));
    its.sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of its) {
      const last = lines[lines.length - 1];
      if (last && last.page === it.page && Math.abs(last.y - it.y) <= 3) last.parts.push(it);
      else lines.push({ page: it.page, y: it.y, parts: [it] });
    }
    for (const l of lines) {
      l.parts.sort((a, b) => a.x - b.x);
      l.x = l.parts[0].x;
      // Some PDFs split words into kerned pieces ("REQ" + "U" + "IREMEN" + "T"). Pieces that touch are joined
      // without a space; a real gap (or an unknown width) gets one.
      let s = '';
      l.parts.forEach((p, k) => {
        const prev = l.parts[k - 1];
        const gap = prev && prev.w != null ? p.x - (prev.x + prev.w) : null;
        if (k && !(gap != null && gap < 1.2) && !/\s$/.test(s)) s += ' ';
        s += p.str;
      });
      l.text = s.replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
    }
    return lines;
  }
  function linesFromText(text) {
    const raw = String(text).split(/\r?\n/).map(s => s.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    // Copied text often splits "NEEDS:" from its value and a course row across lines; stitch them back.
    const out = [];
    const isLabel = s => /^(EARNED|NEEDS|COURSES):$/i.test(s);
    for (let i = 0; i < raw.length; i++) {
      const s = raw[i];
      if (isLabel(s)) {
        const labels = [s]; while (i + 1 < raw.length && isLabel(raw[i + 1])) labels.push(raw[++i]);
        for (const lb of labels) { if (i + 1 < raw.length && !isLabel(raw[i + 1])) out.push(lb + ' ' + raw[++i]); else out.push(lb); }
        continue;
      }
      if (/^(FA|WI|SP|S1|S2|S3|SU|SS)\d{2}\s+\S+(\s\S+)?$/.test(s) && /^\d{1,3}\.\d{2}\s+\S+$/.test(raw[i + 1] || '')) {
        let row = s + ' ' + raw[++i];
        if (raw[i + 1] && !/^(FA|WI|SP|S1|S2|S3|SU|SS)\d{2}\s/.test(raw[i + 1]) && !/:/.test(raw[i + 1]) && !NUMBERED.test(raw[i + 1])) row += ' ' + raw[++i];
        out.push(row); continue;
      }
      out.push(s);
    }
    return out.map((t, i) => ({ page: 1, y: -i, x: null, text: t.replace(/\s+,/g, ',') }));
  }

  /* ---------- helpers ---------- */
  const num = s => { const m = /(\d+(?:\.\d+)?)/.exec(s || ''); return m ? +m[1] : null; };
  function parseNeeds(s) {
    // "3 Courses" | "3 requirements 2.000 GPA" | "48.00 Units" | "2.00 Units 1 Course"
    const out = { raw: s.trim() };
    let m;
    if ((m = /(\d+(?:\.\d+)?)\s*Units?/i.exec(s))) out.units = +m[1];
    if ((m = /(\d+)\s*Courses?/i.exec(s))) out.courses = +m[1];
    if ((m = /(\d+)\s*requirements?/i.exec(s))) out.reqs = +m[1];
    if ((m = /(\d+\.\d+)\s*GPA/i.exec(s))) out.gpa = m[1];
    return out;
  }
  function normCode(dept, n) {
    const m = /^0*(\d+)([A-Z]*)$/.exec(n);
    return m ? `${dept} ${m[1]}${m[2]}` : `${dept} ${n}`;
  }
  function courseCode(raw) {
    // "ECON-001" | "MGT- 004" | "XFER LD005"
    const m = /^([A-Z]{2,5})\s*-\s*([0-9]{1,3}[A-Z]{0,4})$/.exec(raw.trim());
    return m ? normCode(m[1], m[2]) : raw.trim();
  }
  // "MATH- 020A OR 010A,020B OR 010B MGT- 100 TO 199" -> [{ alts:[codes], range? }]
  function parseList(s) {
    const items = [];
    const re = /([A-Z*]{1,6})-\s*([^A-Z*][^]*?)(?=\s[A-Z*]{1,6}-\s|$)/g;
    let m;
    while ((m = re.exec(s))) {
      const dept = m[1];
      for (const grp of m[2].split(',')) {
        const g = grp.trim(); if (!g) continue;
        const r = /^0*(\d+)[A-Z]*\s+TO\s+0*(\d+)/.exec(g);
        if (r) { items.push({ range: `${dept} ${r[1]}–${r[2]}`, dept, from: +r[1], to: +r[2] }); continue; }
        const alts = g.split(/\s+OR\s+/).map(x => x.trim()).filter(x => /^\d{1,3}[A-Z]{0,4}$/.test(x)).map(x => normCode(dept, x));
        if (alts.length) items.push({ alts });
      }
    }
    return items;
  }
  const clip = s => s.length > 150 ? s.slice(0, 147).replace(/,[^,]*$/, '') + ', …' : s;
  const listText = items => items.map(i => i.range || i.alts.join(' or ')).join(', ');

  function gradeStatus(g) {
    if (!g || /^(IP|WIP|PL|\*+)$/i.test(g)) return 'in_progress';
    return 'complete';
  }

  /* ---------- main ---------- */
  function parseAudit(input) {
    const fromPdf = !!input.items;
    let lines = fromPdf ? linesFromItems(input.items) : linesFromText(input.text || '');

    // Cut the page footer.
    const end = lines.findIndex(l => /End of Analysis/i.test(l.text));
    if (end >= 0) lines = lines.slice(0, end);

    const header = { preparedOn: null, catalogYear: null };
    const overall = { status: 'not_complete', label: null, unitsRequired: null, unitsCompleted: null, unitsInProgress: 0, unitsNeeded: null };
    let program = null, college = null;
    const sections = [];
    const notes = [];

    // Header: only a few safe fields. Name, student number and job id are never read.
    for (const l of lines.slice(0, 12)) {
      if (/Prepared/i.test(l.text)) { const d = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(l.text); if (d) header.preparedOn = d[1]; }
      if (/Catalog/i.test(l.text)) { const c = /(Fall|Winter|Spring|Summer)\s+(\d{4})/i.exec(l.text); if (c) header.catalogYear = `${c[1]} ${c[2]}`; }
    }
    const startIdx = lines.findIndex(l => /REQUIREMENTS? (HAS|HAVE)\b.*SATISFIED|ALL REQUIREMENTS/i.test(l.text));
    if (startIdx >= 0) {
      overall.label = lines[startIdx].text;
      overall.status = /NOT/i.test(overall.label) ? 'not_complete' : /IN[- ]PROGRESS/i.test(overall.label) ? 'in_progress' : 'complete';
    }
    const body = lines.slice(Math.max(0, startIdx + 1));

    // Indentation levels (PDF only). base = x of section/heading text.
    let base = null;
    if (fromPdf) {
      const sec = body.find(l => /^>>/.test(l.text));
      base = sec ? sec.x : Math.min(...body.map(l => l.x));
    }
    const isHeadingX = l => fromPdf && l.x <= base + 4;
    const isDetailX = l => fromPdf && l.x > base + 18;

    let section = { title: '', blocks: [], notes: [] };
    sections.push(section);
    let block = null, sub = null, lastCourse = null, lastList = null, run = null, prev = null;

    const newBlock = (title) => {
      block = { title, text: [], earned: null, needs: null, subs: [], courses: [], list: null, structured: false };
      section.blocks.push(block); sub = null; lastCourse = null; lastList = null;
      return block;
    };
    const target = () => sub || block;

    for (const l of body) {
      const t = l.text;
      const gap = prev && prev.page === l.page ? prev.y - l.y : 999;
      prev = l;

      // Section header ">> MAJOR REQUIREMENTS <<"
      let m = /^>>\s*(.+?)\s*<<\s*(.*)$/.exec(t);
      if (m) { section = { title: m[1], term: m[2] || '', blocks: [], notes: [] }; sections.push(section); block = sub = null; run = null; continue; }

      // Structural lines
      if ((m = /^EARNED:\s*(.*)$/i.exec(t))) {
        if (!block) newBlock('');
        const v = parseNeeds(m[1]);
        if (sub && !isHeadingX(l) && (!fromPdf || l.x > base)) sub.earned = v; else block.earned = v;
        block.structured = true; run = null; continue;
      }
      if ((m = /^NEEDS:\s*(.*)$/i.exec(t))) {
        if (!block) newBlock('');
        const v = parseNeeds(m[1]);
        const blockLevel = fromPdf ? l.x < base : (v.reqs != null && !sub);
        if (blockLevel || !sub) { if (blockLevel) block.needs = v; else (sub || block).needs = v; }
        else sub.needs = v;
        block.structured = true; if (sub) sub.structured = true; run = null; continue;
      }
      if ((m = /^COURSES:\s*(.*)$/i.exec(t))) {
        if (!block) newBlock('');
        const tg = target(); tg.list = (tg.list ? tg.list + ' ' : '') + m[1]; lastList = tg;
        block.structured = true; if (sub) sub.structured = true; run = null; continue;
      }
      if (lastList && LIST_CONT.test(t) && (!fromPdf || l.x > base + 60)) { lastList.list += ' ' + t; continue; }
      lastList = null;

      if ((m = COURSE_LINE.exec(t))) {
        if (!block) newBlock('');
        const c = { term: m[1] + m[2], code: courseCode(m[3]), rawCode: m[3], units: m[4], grade: m[5], title: m[6].replace(/\s*\+\+$/, '…'), notes: [] };
        c.status = gradeStatus(c.grade);
        target().courses.push(c); lastCourse = c;
        block.structured = true; if (sub) sub.structured = true; run = null; continue;
      }
      if (lastCourse && NOTE_LINE.test(t) && (!fromPdf || l.x > base + 150)) { lastCourse.notes.push(t); continue; }

      if ((m = NUMBERED.exec(t))) {
        if (!block) newBlock('');
        sub = { title: m[2], or: m[1] === 'OR', text: [], needs: null, courses: [], list: null, structured: false };
        block.subs.push(sub); block.structured = true; lastCourse = null; run = null; continue;
      }

      // Plain text: heading, sub without a number, or description.
      if (fromPdf ? isHeadingX(l) : (!block || (block.structured && (!sub || sub.structured)))) {
        // A new run of heading lines starts after a visible gap (or a page break), or after structure.
        if (run && gap <= 25 && block && !block.structured) { block.text.push(t); continue; }
        newBlock(t); run = block; continue;
      }
      if (fromPdf && isDetailX(l) && block && (!sub || sub.structured) && !(sub && sub.or && !sub.title)) {
        // Unnumbered sub-requirement, e.g. "Synthesis Sequence", "GENERAL TRANSFER STATUS".
        sub = { title: t, or: false, text: [], needs: null, courses: [], list: null, structured: false };
        block.subs.push(sub); block.structured = true; lastCourse = null; continue;
      }
      if (sub && sub.or && !sub.title) { sub.title = t; continue; }
      const tg = target(); if (tg) tg.text.push(t); else notes.push(t);
    }

    /* ---------- tidy blocks: titles, notes, statuses ---------- */
    const allBlocks = [];
    for (const s of sections) {
      const keep = [];
      for (const b of s.blocks) {
        // Join a short first heading line with the next one ("Business Economics" + "Upper Division ...").
        if (b.text.length && b.title.split(' ').length <= 3 && !/Requirements?$/i.test(b.title) && !/^https?:/i.test(b.text[0])) b.title = b.title + ' ' + b.text.shift();
        if (!b.structured && !b.subs.length && /^\([A-Z0-9]{2,6}\)\s/.test(b.title)) { program = program || b.title.replace(/^\([A-Z0-9]+\)\s*/, ''); continue; }
        const isNote = /^[*(]|^IMPORTANT|^Please note/i.test(b.title);
        if (isNote) { notes.push([b.title, ...b.text].join('\n')); continue; }
        if (!b.structured && !b.subs.length) {
          if (b.title.split(' ').length > 7 || b.text.length > 1) { s.notes.push([b.title, ...b.text].join('\n')); continue; }
        }
        const cm = /^(.+?) COLLEGE GENERAL EDUCATION$/i.exec(b.title);
        if (cm && !college) college = cm[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) + ' College';
        keep.push(b);
      }
      s.blocks = keep;
      allBlocks.push(...keep.map(b => (b.section = s.title, b)));
    }

    const subStatus = sb => {
      const ip = sb.courses.some(c => c.status === 'in_progress');
      if (sb.needs) return ip ? 'in_progress' : 'not_complete';
      return ip ? 'in_progress' : 'complete';
    };
    for (const b of allBlocks) {
      b.subs.forEach(sb => sb.status = subStatus(sb));
      const st = [subStatus(b), ...b.subs.map(sb => sb.status)];
      const hasOr = b.subs.some(sb => sb.or);
      if (hasOr) b.status = b.needs ? (b.subs.some(sb => sb.status === 'in_progress') ? 'in_progress' : 'not_complete') : 'complete';
      else b.status = st.includes('not_complete') ? 'not_complete' : st.includes('in_progress') ? 'in_progress' : 'complete';
      // "You need a minimum of 180 units" + "EARNED: 76.50 Units"
      const mu = /minimum of (\d+) units/i.exec(b.title);
      if (mu) {
        overall.unitsRequired = +mu[1];
        if (b.earned?.units != null) overall.unitsCompleted = b.earned.units;
        b.status = (overall.unitsCompleted || 0) >= overall.unitsRequired ? 'complete' : 'not_complete';
      }
    }

    // Every course listed anywhere, once.
    const seen = new Map();
    const walk = (list, b) => list.forEach(c => { const k = c.term + '|' + c.rawCode; if (!seen.has(k)) seen.set(k, { ...c, block: b.title }); });
    for (const b of allBlocks) { walk(b.courses, b); b.subs.forEach(sb => walk(sb.courses, b)); }
    const taken = [...seen.values()];
    overall.unitsInProgress = taken.filter(c => c.status === 'in_progress').reduce((s, c) => s + (+c.units || 0), 0);
    if (overall.unitsRequired != null) overall.unitsNeeded = Math.max(0, overall.unitsRequired - (overall.unitsCompleted || 0) - overall.unitsInProgress);

    /* ---------- audit tree for the "Degree audit" page ---------- */
    const toCourse = c => ({ term: c.term, code: c.rawCode, units: c.units, grade: c.grade, title: c.title + (c.notes.length ? '  · ' + c.notes.join(' · ') : ''), status: c.status });
    const textOf = n => [...n.text,
      n.earned ? `EARNED: ${n.earned.raw}` : '', n.needs ? `NEEDS: ${n.needs.raw}` : '', n.list ? `COURSES: ${n.list}` : ''].filter(Boolean).join('\n');
    const audit = {
      asOf: header.preparedOn, catalogYear: header.catalogYear, program, overall,
      blocks: allBlocks.map(b => ({
        section: b.section, title: b.title, status: b.status, text: textOf(b), courses: b.courses.map(toCourse),
        subs: b.subs.map(sb => ({ title: (sb.or ? 'OR) ' : '') + sb.title, status: sb.status, text: textOf(sb), courses: sb.courses.map(toCourse) }))
      })),
      notes
    };

    /* ---------- planner courses ---------- */
    const isTransfer = c => /^[Tt]/.test(c.grade) && c.grade.length > 1;
    const studentType = taken.some(isTransfer) || allBlocks.some(b => /TRANSFER/i.test(b.title) || b.subs.some(s => /TRANSFER STATUS/i.test(s.title))) ? 'transfer' : 'freshman';
    const planCourses = [];
    const termName = t => { const m = TERM_RE.exec(t); return m ? `${SEASON[m[1]]} 20${m[2]}` : null; };
    for (const c of taken) {
      const xfer = isTransfer(c);
      const real = /^[A-Z]{2,5} \d/.test(c.code);
      planCourses.push({
        code: real ? c.code : (c.title || c.code), title: real ? c.title : `Transfer course${c.notes.length ? ' · ' + c.notes.join(' · ') : ''}`,
        credits: +c.units || 0, status: c.status === 'in_progress' ? 'in_progress' : 'completed',
        term: xfer ? null : termName(c.term), requirement: xfer ? 'Transfer Credit' : c.block
      });
    }
    const already = new Set(planCourses.map(c => c.code));
    const addNeeded = (node, b, label) => {
      const n = node.needs; if (!n) return;
      const items = node.list ? parseList(node.list) : [];
      const count = n.courses || (n.reqs && !node.subs?.length ? n.reqs : 0);
      if (!count) return;                                      // unit-only needs (e.g. 48 upper-division units) stay on the audit page
      const units = n.units && n.courses ? Math.max(2, n.units / n.courses) : 4;
      if (items.length === count && items.every(i => i.alts)) {
        for (const i of items) {
          const code = i.alts[0]; if (already.has(code)) continue;
          planCourses.push({ code, title: i.alts.length > 1 ? 'or ' + i.alts.slice(1).join(', ') : '', credits: 4, status: 'needed', term: null, requirement: b.title });
        }
        return;
      }
      for (let k = 0; k < count; k++) planCourses.push({ code: label, title: items.length ? clip('One of: ' + listText(items)) : (node.text[0] || ''), credits: units, status: 'needed', term: null, requirement: b.title });
    };
    for (const b of allBlocks) {
      if (b.status === 'complete') continue;
      if (b.subs.some(s => s.or)) {                             // pick-one-option blocks become a single slot
        planCourses.push({ code: b.title, title: 'Pick one: ' + b.subs.map(s => s.title).filter(Boolean).join(' / '), credits: 4, status: 'needed', term: null, requirement: b.title });
        continue;
      }
      addNeeded(b, b, b.title);
      for (const s of b.subs) if (s.status !== 'complete') addNeeded(s, b, s.title.replace(/\s*-\s*two 4 unit courses$/i, '').replace(/\s+Needed$/i, ''));
    }
    const ucsd = taken.filter(c => !isTransfer(c)).map(c => termName(c.term)).filter(Boolean);
    const order = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
    ucsd.sort((a, b) => a.split(' ')[1] - b.split(' ')[1] || order[a.split(' ')[0]] - order[b.split(' ')[0]]);
    const firstTerm = ucsd[0] || (studentType === 'transfer' ? header.catalogYear : null);

    return {
      audit,
      plan: { degree: program || '', college: college || '', studentType, firstTerm, totalRequired: overall.unitsRequired || 180, courses: planCourses }
    };
  }

  const api = { parseAudit, parseList, linesFromText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AuditParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
