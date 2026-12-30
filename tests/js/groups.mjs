// The source scans read some folders as one text: the files that together are one part of the page.
// Every other module under static/ is a group of its own.
import fs from 'node:fs';
import path from 'node:path';

export const STATIC = path.join(import.meta.dirname, '../../src/orberad_xr/static');

export const GROUPS = {
  chat: ['chat/*.js'],
  ctl: ['ctl/*.js'],
  gallery: ['debug/gallery*.js'],
  menu: ['menu/*.js'],
  page: ['page/*.js'],
  panel: ['ui/panel*.js', 'ui/icons.js', 'ui/atlas.js'],
  roomctl: ['rooms/ctl*.js'],
  roomlayer: ['rooms/layer*.js', 'rooms/shapes.js'],
  roommenu: ['rooms/menu*.js'],
  scene: ['scene/*.js'],
};

const modules = fs
  .readdirSync(STATIC, { recursive: true })
  .filter((f) => f.endsWith('.js') && !f.startsWith('vendor/'))
  .sort();

const matches = (pattern, file) =>
  new RegExp('^' + pattern.replaceAll('.', '\\.').replaceAll('*', '[^/]*') + '$').test(file);

// group name -> files; a pattern that matches nothing is an error
export function groups() {
  const out = new Map();
  const taken = new Set();
  for (const [name, patterns] of Object.entries(GROUPS)) {
    const files = patterns.flatMap((p) => {
      const found = modules.filter((f) => matches(p, f));
      if (!found.length) throw new Error('no file for ' + p);
      return found;
    });
    out.set(name, files);
    for (const f of files) taken.add(f);
  }
  for (const f of modules) if (!taken.has(f)) out.set(f, [f]);
  return out;
}

export const groupSource = (files) =>
  files.map((f) => fs.readFileSync(path.join(STATIC, f), 'utf8')).join('\n');

// the exports of the files of a group that have FIT_CASES (the page's entry cannot load in node);
// the cases of several files are one list
export async function importGroup(files) {
  const own = files.filter((f) => /export const FIT_CASES\b/.test(groupSource([f])));
  const mods = await Promise.all(own.map((f) => import(path.join(STATIC, f))));
  const cases = new Set(mods.flatMap((m) => m.FIT_CASES || []));
  return Object.assign({}, ...mods, cases.size ? { FIT_CASES: [...cases] } : {});
}
