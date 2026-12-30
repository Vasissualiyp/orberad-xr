// A made-up room kind and room mode that fill every member of the points xr.room_kinds and xr.modes: a plant layer
// with a garden mode. It imports nothing, so a page can load it as it is. `log` records what was called; `fault`
// makes every layer method and function of the items misbehave: 'throw', 'nonsense' or 'slow' (an async method).

export function sample() {
  const s = { log: [], fault: null, apis: [] };
  // what a member does: record the call, then answer well or misbehave
  const does =
    (name, good) =>
    (...args) => {
      s.log.push([name, ...args]);
      if (s.fault === 'throw') throw new Error(name + ' broke');
      if (s.fault === 'nonsense') return NONSENSE[name] === undefined ? 42 : NONSENSE[name];
      if (s.fault === 'slow') return Promise.reject(new Error(name + ' came too late'));
      return typeof good === 'function' ? good(...args) : good;
    };
  const NONSENSE = {
    pick: { id: 7, dist: 'near', point: 'there' },
    stickClaim: 'room-point',
    bindings: 'none',
    labels: ['a'],
    perf: { line: 5 },
    band: {},
    back: { st: null },
  };
  const layer = {
    sync: does('sync'),
    pick: does('pick', { id: 'o-0000a1', dist: 1.5, point: [1, 0.5, -1] }),
    onInput: does('onInput', true),
    claimGrip: does('claimGrip', true),
    stickClaim: does('stickClaim', 'plant+click'),
    onStick: does('onStick', true),
    onMode: does('onMode'),
    onBack: does('onBack', true),
    ghost: does('ghost', true),
    frame: does('frame'),
    onServer: does('onServer'),
    openPage: does('openPage'),
    hostPage: does('hostPage', {
      id: 'plant-page',
      spec: () => ({ buttons: [] }),
      press: () => true,
      hide: () => {},
    }),
    hook: does('hook', { plants: 1 }),
    perf: does('perf', { line: 'plants 1', data: { plants: 1 } }),
    button: does('button', true),
    bindings: does('bindings', { 'R.A:press': 'water' }),
    labels: does('labels', { water: 'Water' }),
    dispose: does('dispose'),
  };
  s.layer = layer;
  s.create = (api) => {
    s.apis.push(api);
    return layer;
  };
  s.item = (over = {}) => ({
    kind: 'plant',
    menu: 'Plants',
    create: s.create,
    radius: 0.08,
    needsAligned: true,
    mode: 'garden',
    sym: 'cube',
    faceUser: true,
    max: 3,
    label: 'Plant',
    plugin: 'plantkit',
    defaultExt: does('defaultExt', { leaves: 3 }),
    attach: does('attach', (flags) => !!flags.watering),
    bounds: does('bounds', { min: [-0.1, 0, -0.1], max: [0.1, 0.3, 0.1] }),
    alignSkip: does('alignSkip', (o) => o.ext.leaves > 2),
    guardWrite: does('guardWrite', (before, after, why) =>
      why === 'obj-remove' ? 'Water it first' : null,
    ),
    ...over,
  });
  // the other two ways to name the module, and a kind drawn by the plant layer
  s.module = () => ({ createKindLayer: s.create });
  s.url =
    'data:text/javascript,' +
    encodeURIComponent('export function createKindLayer() { return { sync() {} }; }');
  s.seedling = { kind: 'seedling', menu: 'Seedlings', owner: 'plant' };
  s.mode = (over = {}) => ({
    id: 'garden',
    label: 'Garden',
    colour: '#3ecf6e',
    chip: 'garden',
    panel: 'plant-page',
    readOnly: true,
    locks: 'The garden is on',
    buttons: { 'R.A:press': 'water', 'R.B:press': 'back', 'R.B:hold': 'recentre' },
    labels: { water: 'Water' },
    words: { water: 'water' },
    keepMenu: true,
    reopenPage: true,
    stopId: 'plant-stop',
    band: does('band', ({ crumbs }) => ['Garden', ...(crumbs || [])].join(' / ')),
    // two levels: inside a bed, Back goes out of it; at the top, Back leaves
    back: does('back', (st, ev) =>
      ev.atRoot
        ? { st: { ...st, mode: 'none' }, fx: [{ fx: 'exited', mode: st.mode, why: 'back' }] }
        : { st, fx: [{ fx: 'up' }] },
    ),
    ...over,
  });
  // a page of the widget gallery and a fit case of it (xr.gallery, xr.fit_cases)
  const page = () => ({
    title: 'Plants',
    sub: 'what the garden mode shows',
    sym: 'cube',
    sections: [
      {
        list: [
          {
            id: 'plant-row',
            text: 'Fern',
            sub: '3 leaves',
            sym: 'cube',
            pill: { text: 'ok', tone: 'ok' },
          },
        ],
      },
      { buttons: [{ id: 'plant-water', label: 'Water', style: 'primary' }] },
    ],
  });
  s.gallery = () => ({ id: 'plant', label: 'Plants', page: does('gallery', page) });
  s.fitCase = () => ({
    id: 'plant-page',
    kind: 'gallery',
    w: 0.8,
    h: 0.8,
    spec: does('fitSpec', () => ({ title: 'Plants', rows: [], buttons: [] })),
  });
  return s;
}
