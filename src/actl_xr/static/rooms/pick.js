// The start page Room block and its default selection.
// DOM only (textContent, no HTML strings); network work is done by the callbacks boot.js passes in.
export function defaultRoom(listing, device) {
  const l = listing && typeof listing === 'object' ? listing : {};
  const rooms = Array.isArray(l.rooms) ? l.rooms.filter((r) => r && typeof r.id === 'string') : [];
  const has = (id) => rooms.some((r) => r.id === id);
  if (l.room_active && typeof l.room_active === 'object' && !Array.isArray(l.room_active)) {
    if (device != null && Object.prototype.hasOwnProperty.call(l.room_active, device)) {
      const v = l.room_active[device];
      if (v === 'travel') return 'travel';
      if (v == null) return null;
      if (has(v)) return v;
    }
  }
  if (l.travel === true) return 'travel';
  if (typeof l.room === 'string') {
    if (l.room === 'travel' || has(l.room)) return l.room;
  }
  if (l.room && typeof l.room === 'object' && typeof l.room.id === 'string') {
    if (has(l.room.id) || !rooms.length) return l.room.id;
  }
  if (!rooms.length) return null;
  let best = null,
    bestT = '';
  for (const r of rooms) {
    const t = typeof r.last_used === 'string' ? r.last_used : '';
    if (best === null || t > bestT) {
      best = r.id;
      bestT = t;
    }
  }
  return best;
}

function fmtCm(v) {
  const n = Math.round(Number(v) * 10) / 10;
  return String(Number.isFinite(n) ? n : v);
}

function ago(iso, nowMs) {
  if (typeof iso !== 'string' || !iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const sec = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (sec < 60) return 'just now';
  if (sec < 3600) return Math.floor(sec / 60) + ' min ago';
  if (sec < 86400) return Math.floor(sec / 3600) + ' h ago';
  return Math.floor(sec / 86400) + ' d ago';
}

function roomStatus(room, nowMs) {
  const a = room && room.aligned;
  if (room && room.calibrated === false) return 'not calibrated';
  if (!a) return 'never aligned';
  const parts = [];
  if (
    a &&
    typeof a === 'object' &&
    a.residual_cm != null &&
    Number.isFinite(Number(a.residual_cm))
  ) {
    parts.push('aligned ' + fmtCm(a.residual_cm) + ' cm');
  } else {
    parts.push('aligned');
  }
  if (a && typeof a === 'object' && a.strategy) parts.push(String(a.strategy));
  const when = a && typeof a === 'object' ? a.at || room.last_used : room.last_used;
  const rel = ago(when, nowMs);
  if (rel) parts.push(rel);
  return parts.join(' · ');
}

function fire(fn, ...args) {
  if (typeof fn !== 'function') return;
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {
    /* callback reports its own errors */
  }
}

function button(testid, label, className) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('data-testid', testid);
  b.textContent = label;
  if (className) b.className = className;
  return b;
}

function radioRow(name, testid, text, value, checked, disabled, onPick) {
  const label = document.createElement('label');
  label.className = 'xr-room-row';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = name;
  input.value = value == null ? '' : String(value);
  input.checked = !!checked;
  input.disabled = !!disabled;
  input.setAttribute('data-testid', testid);
  input.addEventListener('change', () => {
    if (!input.checked || disabled) return;
    fire(onPick, value);
  });
  label.append(input, document.createTextNode(' ' + text));
  return label;
}

export function renderRooms(el, listing, options = {}) {
  if (!el) return;
  const { ro = false, onSelect, onCreate, onRename, onDelete, onProbe } = options || {};
  const data = listing && typeof listing === 'object' ? listing : {};
  const readOnly = !!(ro || data.ro);
  const rooms = Array.isArray(data.rooms)
    ? data.rooms.filter((r) => r && typeof r.id === 'string')
    : [];
  const nowMs = typeof Date !== 'undefined' ? Date.now() : 0;
  const selected = defaultRoom(data, options && options.device);

  while (el.firstChild) el.removeChild(el.firstChild);
  el.setAttribute('data-testid', 'xr-rooms');

  const title = document.createElement('h2');
  title.textContent = 'Room';
  el.append(title);

  const list = document.createElement('div');
  list.className = 'xr-room-list';

  for (const r of rooms) {
    const row = document.createElement('div');
    row.className = 'xr-room-item';
    const name = r.name == null ? r.id : String(r.name);
    const text = name + ' · ' + roomStatus(r, nowMs);
    const label = radioRow(
      'xr-room',
      'xr-room-' + r.id,
      text,
      r.id,
      selected === r.id,
      readOnly,
      onSelect,
    );

    const rename = button('xr-room-rename-' + r.id, 'Rename');
    rename.disabled = readOnly;
    rename.addEventListener('click', () => {
      if (readOnly) return;
      const w = typeof window !== 'undefined' ? window : null;
      if (!w || typeof w.prompt !== 'function') return;
      const got = w.prompt('Room name', name);
      if (got == null) return;
      const next = String(got).trim();
      if (!next || next.length > 40) return;
      const low = next.toLowerCase();
      if (
        rooms.some(
          (o) => o.id !== r.id && String(o.name == null ? o.id : o.name).toLowerCase() === low,
        )
      )
        return;
      if (next === name) return;
      fire(onRename, r.id, next);
    });

    const del = button('xr-room-delete-' + r.id, 'Delete');
    del.disabled = readOnly;
    del.addEventListener('click', () => {
      if (readOnly) return;
      const w = typeof window !== 'undefined' ? window : null;
      if (w && typeof w.confirm === 'function' && !w.confirm('Delete room "' + name + '"?')) return;
      fire(onDelete, r.id);
    });

    row.append(label, rename, del);
    list.append(row);
  }

  // where the calibration is (it lives in the headset only)
  const sel = rooms.find((r) => r.id === selected);
  if (sel && (sel.calibrated === false || !sel.aligned)) {
    const hint = document.createElement('p');
    hint.className = 'xr-room-hint';
    hint.setAttribute('data-testid', 'xr-room-hint');
    hint.textContent =
      sel.calibrated === false
        ? 'Enter the headset: Menu > Room > Calibrate room (touch 2-3 real corners).'
        : 'Enter the headset: Menu > Room > Align room.';
    list.append(hint);
  }
  list.append(
    radioRow('xr-room', 'xr-room-none', 'No room', 'none', selected == null, readOnly, () =>
      fire(onSelect, null),
    ),
  );
  list.append(
    radioRow(
      'xr-room',
      'xr-room-travel',
      'I am travelling',
      'travel',
      selected === 'travel',
      readOnly,
      () => fire(onSelect, 'travel'),
    ),
  );
  el.append(list);

  const newBtn = button('xr-room-new', 'New room…');
  newBtn.disabled = readOnly;

  const form = document.createElement('div');
  form.className = 'xr-room-new-form';
  form.hidden = true;
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 40;
  input.name = 'xr-room-name';
  input.placeholder = 'Room name';
  input.setAttribute('data-testid', 'xr-room-name');
  input.setAttribute('aria-label', 'Room name');
  input.disabled = readOnly;
  const createBtn = button('xr-room-create', 'Create');
  createBtn.disabled = readOnly;
  const message = document.createElement('span');
  message.className = 'xr-room-msg';
  message.setAttribute('data-testid', 'xr-room-msg');

  const submit = () => {
    if (readOnly) return;
    const name = String(input.value || '').trim();
    if (!name || name.length > 40) {
      message.textContent = 'Room name must be 1-40 characters';
      return;
    }
    const low = name.toLowerCase();
    if (rooms.some((r) => String(r.name == null ? r.id : r.name).toLowerCase() === low)) {
      message.textContent = 'That name is already used';
      return;
    }
    message.textContent = '';
    fire(onCreate, name);
  };
  createBtn.addEventListener('click', submit);
  input.addEventListener('keydown', (ev) => {
    if (ev && ev.key === 'Enter') {
      ev.preventDefault();
      submit();
    }
  });
  newBtn.addEventListener('click', () => {
    if (readOnly) return;
    form.hidden = false;
    try {
      input.focus();
    } catch {
      /* not focusable in this environment */
    }
  });
  form.append(input, createBtn, message);

  const probeBtn = button('xr-probe-ar', 'Probe AR features');
  probeBtn.disabled = readOnly;
  probeBtn.addEventListener('click', () => {
    if (!readOnly) fire(onProbe);
  });

  el.append(newBtn, form, probeBtn);
}
