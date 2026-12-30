import * as Q from '../kernel/quality.js';
import { pointsPageOnce } from './menupoints.js';
import { H_ROOM, LABELS, WIZ_INTRO, btn, hdrBtn, qualityRow, sw } from './menuroom.js';
import { PRESETS, activePresetId, presetList } from './room.js';
import * as T from '../ui/theme.js';
import { page as UIPage, perPage } from '../ui/ui.js';
import { armBtn, chip as UIChip, iconBtn, pager, steps as UISteps } from '../ui/widgets.js';

// the calibration wizard (create / align / check / re-mark) as a page of the Room panel
export function wizardPage(args) {
  return dropping(3, (drop) => wizardOnce({ ...args, drop }));
}

function wizardOnce({ room, w, st, lock, measure, drop }) {
  const mode = w.mode || 'create';
  let line = '';
  // create names the NEXT point (chip one shot); with no type the point is Point n
  if (mode === 'create') {
    const n = (w.count || 0) + 1;
    const chipLab = w.nextType != null && Array.isArray(w.labels) ? w.labels[w.nextType] || '' : '';
    const lab = w.nextLabel || chipLab;
    line = lab
      ? `Next point: ${n}. ${lab}: touch it with the tip and press the trigger`
      : `Touch point ${n} with the tip of your controller and press the trigger`;
    if (w.presetCap)
      line = `Preset ${w.presetName ? '"' + w.presetName + '" ' : ''}points: touch each one, then Done (${w.count || 0} of ${PRESETS.points})`;
  } else if (mode === 'align') {
    // n of total with the next point's number and name; the last stored point solves by itself
    const total = Number.isInteger(w.total)
      ? w.total
      : room.calib && Array.isArray(room.calib.points)
        ? room.calib.points.length
        : 0;
    const count = w.count || 0;
    if (w.result) {
      const nT = count > 0 ? count : total;
      const res = w.result;
      const rTxt =
        res.residualCm != null && Number.isFinite(Number(res.residualCm))
          ? ' ' + Number(res.residualCm).toFixed(1) + ' cm' + (res.quality ? ' ' + res.quality : '')
          : '';
      line = `All ${nT} points touched:${rTxt}. Accept or Redo`;
      if (!rTxt) line = `All ${nT} points touched: Accept or Redo`;
    } else if (total && count >= total) {
      line = `All ${total} points touched: press Done`;
    } else if (total && count < total) {
      const n = count + 1;
      const nm = (w.next && w.next.name) || 'Point ' + n;
      line = `Align: touch point ${n} of ${total}: ${n}. ${nm}`;
    } else {
      line = `Align: touch point ${count + 1} in the same order`;
    }
  } else if (mode === 'check') line = 'Check: touch point 1 with the tip and press the trigger';
  else if (mode === 'remark')
    line = `Re-mark ${w.remarkLabel || 'the object'}: touch its real feature with the tip and press the trigger`;
  const subline =
    w.result && mode !== 'create'
      ? `Result: ${w.result.residualCm == null ? '2 points: no check' : Number(w.result.residualCm).toFixed(1) + ' cm · ' + (w.result.quality || '')}` +
        (Array.isArray(w.result.per) && w.result.per.length
          ? ' · ' + w.result.per.map((x) => x.label + ' ' + Number(x.cm).toFixed(1)).join(', ')
          : '')
      : w.note || '';
  // the approximate alignment (the prompt panel carries the same Yes / No; these are the fallback)
  const ap = mode === 'align' ? w.approx : null;
  let apLine = '';
  if (ap && ap.phase === 'ask') line = 'Approximate alignment from these 2 points?';
  else if (ap && ap.phase === 'on' && !w.result) {
    // move the ghost, press Confirm; the frame is solved again after each; the last Confirm aligns
    const nm = ap.curLabel
      ? `"${ap.curLabel}"`
      : `point ${Number.isInteger(ap.cur) ? ap.cur + 1 : ''}`;
    line = ap.left
      ? `Grip ${nm} onto its real spot, then Confirm (${ap.left} left)`
      : 'Approximate alignment: all points confirmed: press Done';
    apLine =
      (ap.learnNote ? ap.learnNote + ' · ' : '') +
      'Unconfirmed points are not used. The frame is solved again after each Confirm';
  }
  const first = mode === 'create' && !(w.count > 0);
  const total =
    mode === 'align'
      ? Number.isInteger(w.total)
        ? w.total
        : room.calib && Array.isArray(room.calib.points)
          ? room.calib.points.length
          : 0
      : 0;
  const count = w.count || 0;
  const title =
    {
      create: w.presetCap ? 'Preset points' : 'Calibrate room',
      align: 'Align room',
      check: 'Check room',
      remark: 'Re-mark',
    }[mode] || 'Room';
  const chip =
    mode === 'align' && total
      ? { text: `${Math.min(count + 1, total)} of ${total}`, colour: T.TONE.accent.fg }
      : mode === 'create'
        ? { text: `${count} placed`, colour: T.TONE.accent.fg }
        : { text: mode, colour: T.TONE.accent.fg };
  const sections = [];
  // progress: one dot per point
  if (drop < 2 && (mode === 'create' || (mode === 'align' && total))) {
    const n =
      mode === 'align' ? total : w.presetCap ? PRESETS.points : Math.max(3, Math.min(8, count + 1));
    sections.push({
      steps: UISteps(n, Math.min(count, n), { current: count < n && !w.result ? count : null }),
    });
  }
  const body = [{ text: line, role: 'heading', maxLines: 2, data: true }];
  if (w.result && mode === 'align') {
    const g = Q.gauge(w.result.residualCm);
    body.push({
      cells: [
        qualityRow('wiz-quality', g, {
          title: g.known ? `${g.cm} cm` : 'No check',
          sub: g.known ? 'residual of the alignment' : '2 points: nothing to compare',
        }),
      ],
      h: 'big',
      gap: 8,
    });
  }
  if (subline || apLine)
    body.push({
      text: subline || apLine,
      role: 'meta',
      maxLines: 3,
      data: true,
      gap: 8,
      colour: w.result && w.result.quality === 'poor' ? T.C.warn : undefined,
    });
  if (ap && ap.phase === 'on' && !w.result && ap.left) {
    body.push({
      buttons: [
        btn(
          'wiz-approx-confirm',
          ap.curMoved
            ? 'Confirm ' + (ap.curLabel || 'point')
            : 'Confirm ' + (ap.curLabel || 'point') + ' (as predicted)',
          'primary',
          lock,
          { data: true, sym: 'check' },
        ),
      ],
    });
  }
  if (ap && ap.phase === 'ask')
    body.push({
      buttons: [
        btn('wiz-approx-yes', 'Yes', 'primary', lock, { sym: 'check' }),
        btn('wiz-approx-no', 'No, place all points myself', 'plain', lock, { sym: 'close' }),
      ],
    });
  sections.push({ card: { heading: '', sections: body } });
  if (mode === 'create') {
    const labels = Array.isArray(w.labels) && w.labels.length ? w.labels : LABELS;
    sections.push({
      chips: labels
        .slice(0, 5)
        .map((lab, i) =>
          UIChip('wiz-label-' + i, lab, { on: i === w.nextType, data: true, disabled: !!lock }),
        ),
    });
  }
  // undo, and the from-afar switch with its distance (the stick sets it along the ray)
  const far = w.far || {};
  const cells = [
    iconBtn('wiz-undo', 'undo', { tip: 'Undo the last point', disabled: lock || !(w.count > 0) }),
  ];
  if (mode === 'create' || mode === 'align')
    cells.push(
      sw('wiz-far', 'From afar', !!far.on, lock, {
        sym: 'ruler',
        ...(far.on ? { sub: Number(far.dist || 0).toFixed(2) + ' m' } : {}),
      }),
    );
  sections.push({ cells, h: 'std' });
  const second = [];
  if (mode === 'align' && ap && ap.phase === 'on' && !w.result)
    second.push(
      btn('wiz-approx-accept', 'Accept predicted points', 'plain', lock || !ap.left, {
        sym: 'check',
      }),
    );
  // edit the placed points
  if (mode === 'create' || mode === 'align')
    second.push(btn('page-points', 'Edit points', 'plain', !(w.count > 0), { sym: 'point' }));
  // a room with presets shows the one in use here and can switch it, also in the middle of an alignment
  if (mode === 'align' && Array.isArray(room.presets) && room.presets.length) {
    const pl = presetList(room),
      pid = activePresetId(room);
    second.push(
      btn('wiz-preset', 'Preset: ' + (pl.find((x) => x.id === pid) || pl[0]).name, 'plain', false, {
        data: true,
        sym: 'layers',
      }),
    );
  }
  if (second.length) sections.push({ h: 'compact', buttons: second });
  // the first screen: what to touch and how, before the first point
  if (first && drop < 1) sections.push({ text: WIZ_INTRO, role: 'meta', maxLines: 4 });
  // footer: the primary at the right; Redo (ghost) and Done / Accept
  const foot = [];
  if (mode !== 'check' && mode !== 'remark') {
    if (w.result && mode === 'align')
      foot.push(btn('wiz-redo', 'Redo', 'ghost', lock, { sym: 'redo' }));
    // Done is primary when the solve was refused (all touched or an early Done); Accept is primary with a result
    const donePrimary =
      mode === 'align' &&
      !w.result &&
      (w.count || 0) >= 2 &&
      !(ap && (ap.phase === 'ask' || (ap.phase === 'on' && ap.left))); // one primary per page: the approx buttons take it
    foot.push(
      btn(
        'wiz-done',
        'Done',
        donePrimary || (mode === 'create' && (w.count || 0) >= 2) ? 'primary' : 'plain',
        lock || (w.count || 0) < 2,
        { sym: 'check' },
      ),
    );
    if (w.result && mode === 'align') {
      const armed = w.result.quality === 'poor' && w.acceptArmed;
      const acc = btn('wiz-accept', 'Accept', 'primary', lock, { sym: 'check' });
      foot.push(armed ? armBtn(acc, 'Accept again') : acc);
    }
  }
  return UIPage({
    kind: 'room',
    H: H_ROOM,
    title,
    sub: String(room.name || ''),
    sym: 'target',
    chip,
    data: { sub: true },
    sections,
    headerButtons: [hdrBtn('wiz-cancel', 'close', 'Cancel')],
    footer: foot.length ? { buttons: foot } : undefined,
    measure,
  }).spec;
}

// the list rows of a paged list: which slice fits (ui.perPage with the pager row counted) and the pager buttons when there is more
export function pagedList(def, listAt, rows, pageNo, ids, h = 'compact') {
  const n = rows.length;
  const probe = {
    ...def,
    sections: def.sections.map((s, i) => (i === listAt ? { list: rows, h } : s)),
  };
  probe.sections.splice(listAt + 1, 0, { buttons: pager(ids[0], ids[1], 0, 2), h: 'compact' });
  const per = n ? Math.max(1, perPage(probe, listAt)) : 1;
  const pages = Math.max(1, Math.ceil(n / per));
  const page = Math.max(0, Math.min(pages - 1, Number.isInteger(pageNo) ? pageNo : 0));
  return { per, pages, page, slice: rows.slice(page * per, page * per + per) };
}

export const withPager = (sections, listAt, pl, ids, h = 'compact') => {
  const out = sections.slice();
  out[listAt] = { list: pl.slice, h };
  if (pl.pages > 1)
    out.splice(listAt + 1, 0, { h: 'compact', buttons: pager(ids[0], ids[1], pl.page, pl.pages) });
  return out;
};

// run a once-builder with growing `drop` levels until it fits (the optional helper lines and card headings give way first)
export const dropping = (levels, once, wantRows = 0) => {
  let spec = null;
  for (let drop = 0; drop < levels; drop++) {
    spec = once(drop);
    // a paged page also gives its helper lines up while fewer than `wantRows` of its rows fit (when it has that many)
    const pi = spec.pageInfo;
    if (!spec.overflow && !(wantRows && pi && pi.total > wantRows && pi.per < wantRows)) break;
  }
  return spec;
};

// the Points page: every point (a tappable row: its number, name, frame / reference, how far an edit moved it and its
// residual as a coloured pill); the selected one opens an editor card under the list: rename (field with the voice and apply buttons, a
// chip or a recent name), frame / reference switch, re-place (the next trigger, or ray + grip on its marker), nudge 1 cm per axis, delete,
// go to. Undo and From afar are in the footer. `pageNo` null = the page of the selected point. -> spec with `pageInfo` {page, pages}
export function pointsPageSpec({
  info = { points: [] },
  lock = false,
  pageNo = null,
  measure,
} = {}) {
  // the naming helpers (recent names, then the label chips, then the card heading) give way when even one point row cannot fit with them
  return dropping(4, (drop) => pointsPageOnce({ info, lock, pageNo, measure, drop }), 2);
}
