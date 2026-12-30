// (here, not in the room modules: ctl/ may not import room modules statically): what the menu's Room button, the Room page's main button and the "not calibrated" prompt say. `room` the
// selected room (null: none), `code` the room controller's status code (unaligned | calibrated | anchored | stage | needs-check).
// -> {state: 'none'|'uncalibrated'|'unaligned'|'aligned', chip, label, accent (bool), primary: {label, mode}, prompt (text|null)}
export function roomState(room, code = 'unaligned') {
  if (!room)
    return {
      state: 'none',
      chip: 'no room',
      label: 'Room  ·  no room  ›',
      accent: true,
      primary: null,
      prompt: null,
    };
  const name = String(room.name || 'Room').slice(0, 40);
  const pts = room.calib && Array.isArray(room.calib.points) ? room.calib.points.length : 0;
  if (pts < 2)
    return {
      state: 'uncalibrated',
      chip: name + ' · not calibrated',
      label: 'Room  ·  ' + name + ' · not calibrated  ›',
      accent: true,
      primary: { label: 'Calibrate room', mode: 'create' },
      prompt: 'Room ' + name + ' is not calibrated.',
    };
  if (!code || code === 'unaligned')
    return {
      state: 'unaligned',
      chip: name + ' · not aligned',
      label: 'Room  ·  ' + name + ' · not aligned  ›',
      accent: true,
      primary: { label: 'Align room', mode: 'align' },
      prompt: 'Room ' + name + ' is not aligned.',
    };
  return {
    state: 'aligned',
    chip: name + ' · aligned',
    label: 'Room  ·  ' + name + ' · aligned  ›',
    accent: false,
    primary: { label: 'Align', mode: 'align' },
    prompt: null,
  };
}

// the launch prompt's text and state machine. `aligned` is the room's STORED record (room.aligned: residual_cm, at), so
// "aligned" at entry is shown with its residual and age and is no longer misleading. -> {state, text, align: label of the first button}
export function roomHint(room, code = 'unaligned', nowMs = Date.now()) {
  const rs = roomState(room, code);
  if (rs.state === 'none') return null;
  const name = String(room.name || 'Room').slice(0, 24);
  if (rs.state === 'uncalibrated')
    return { state: rs.state, text: 'Room ' + name + ': not calibrated', align: 'Calibrate now' };
  let stat = 'not aligned';
  if (rs.state === 'aligned') {
    const a = room.aligned || {};
    const cm =
      a.residual_cm != null && Number.isFinite(Number(a.residual_cm))
        ? Math.round(Number(a.residual_cm)) + ' cm'
        : null;
    const t = a.at ? Date.parse(a.at) : NaN;
    let age = null;
    if (Number.isFinite(t)) {
      const m = Math.max(0, (nowMs - t) / 60000);
      age =
        m < 2
          ? 'just now'
          : m < 90
            ? Math.round(m) + ' min ago'
            : m < 2880
              ? Math.round(m / 60) + ' h ago'
              : Math.round(m / 1440) + ' d ago';
    }
    stat = 'aligned' + (cm ? ' ' + cm : '') + (age ? ', ' + age : '');
  }
  return { state: rs.state, text: 'Room ' + name + ': align now?\n' + stat, align: 'Align now' };
}

// one decision per tick: 'show' once per launch (also when aligned), 'close' when an alignment starts by other means, else 'none'
export function roomPromptStep(st = {}) {
  if (st.open) return st.wizard || (st.mode && st.mode !== 'none') || !st.room ? 'close' : 'none';
  if (st.done || !st.room || st.preview || st.wizard || (st.mode && st.mode !== 'none'))
    return 'none';
  return 'show';
}

// the wizard's first screen
export const WIZARD_INTRO = [
  'Touch 2-3 real, fixed corners (a table corner, a door frame), at least 0.5 m apart,',
  'with an index fingertip or the controller tip. The white dot is the point that counts:',
  'hold still about 0.3 s, then press the trigger (or pinch). Undo takes a point back; Done finishes.',
];
