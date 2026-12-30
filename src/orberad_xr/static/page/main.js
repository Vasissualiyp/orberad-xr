// Starts the headset page: the start page's markup in core's empty #app, core's start-up (the session,
// the plugins of this page and their points), then boot().
import { startPage } from '@orberad/sdk';
import { bindSdk, defineOn } from '../kernel/points.js';
import { boot, setMsg } from './boot.js';

const HINT =
  'click = trigger · right-drag = grip · wheel = scroll · Space = talk · R = recenter · Esc = cancel · arrows = look';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

export function buildPage(host) {
  const canvas = el('canvas', { id: 'xr-canvas' });
  canvas.hidden = true;
  host.append(
    el(
      'main',
      { id: 'xr-start' },
      el('h1', {}, 'orberad headset'),
      el('table', { id: 'xr-probe' }),
      el('div', { id: 'xr-layouts' }),
      el('div', { id: 'xr-rooms' }),
      el('div', { class: 'row', id: 'xr-buttons' }),
      el('p', { id: 'xr-msg', role: 'status' }),
    ),
    canvas,
    el('div', { id: 'xr-hint' }, HINT),
  );
}

// the listing of the headset settings and layouts that page.py put into the boot block
function bootListing() {
  try {
    return JSON.parse(document.getElementById('boot').textContent).xr || null;
  } catch {
    return null;
  }
}

async function main() {
  buildPage(document.getElementById('app'));
  try {
    const { session, failed } = await startPage({
      sse: false, // the controller opens its own stream, with its watch list
      before: (sdk) => {
        defineOn(sdk);
        bindSdk(sdk);
      },
    });
    await boot({ session, listing: bootListing(), failed });
  } catch (e) {
    setMsg(e && e.message ? e.message : 'Failed to load');
  }
}

// not awaited: the plugins of the page import `@plugin/xr`, which waits for this module
main();
