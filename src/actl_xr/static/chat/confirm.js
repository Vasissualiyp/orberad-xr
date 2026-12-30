import { chatSpec, confirmSpec, newGroupSpec, nowOf, refParts, toastOf } from './page.js';
import * as store from '../fleet/store.js';
import { clampPanel, facing, place as logicPlace } from '../math/geom.js';
import { fit } from '../ui/audit.js';
import { createPanel } from '../ui/panel.js';
import * as xrtext from '../ui/text.js';
import * as T from '../ui/theme.js';

export function openConfirm(ctx, chat, option) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const now = () => nowOf(ctx);
  const shownAt = now();
  if (chat._confirm) {
    try {
      chat._confirm.close();
    } catch {
      /* replaced */
    }
  }
  const id = chat.id + '-c';
  const panel = createPanel({ id, w: 0.7, h: 0.63, kind: 'confirm', THREE });
  const head =
    typeof ctx.head === 'function'
      ? ctx.head()
      : ctx.scene.head
        ? ctx.scene.head()
        : { pos: [0, 1.6, 0] };
  const hp = (head && head.pos) || [0, 1.6, 0];
  const base = (chat.place && chat.place.pos) || [0, 1.6, -1];
  let dx = hp[0] - base[0],
    dy = hp[1] - base[1],
    dz = hp[2] - base[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const pos = [
    base[0] + (dx / len) * 0.12,
    base[1] + (dy / len) * 0.12,
    base[2] + (dz / len) * 0.12,
  ];
  const place = logicPlace(pos, facing(pos, hp));
  if (typeof panel.setPlace === 'function') panel.setPlace(place);
  if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);

  const shownCard = chat.card || {};
  const shownState = shownCard.state || '';
  const shownSince = shownCard.state_since || '';
  const pv = xrtext.promptView(chat.card, chat.brief);
  const promptText = (pv && pv.text) || '';
  const expectSince = (pv && pv.expectSince) || null;
  let closed = false,
    busy = false,
    timer = null;
  const name = () =>
    (chat.card && (chat.card.name || chat.card.sid || chat.card.key)) || refParts(chat.ref).key;
  const enabled = () => now() - shownAt >= 600;

  const confirm = {
    panel,
    shownAt,
    place,
    chat,
    text: promptText,
    rows: [],
    onCard(card) {
      if (closed || !card) return;
      if ((card.state || '') !== shownState || (card.state_since || '') !== shownSince) {
        confirm.close();
        toastOf(ctx, 'The prompt changed');
      }
    },
    close() {
      if (closed) return;
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (chat._confirm === confirm) chat._confirm = null;
      if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
      if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
    },
    draw() {
      if (closed) return;
      if (typeof panel.draw === 'function')
        panel.draw(
          confirmSpec(
            { name: name(), text: promptText, option, busy, on: enabled() },
            panel.measureFn,
          ),
        );
    },
    press(button) {
      if (closed) return;
      if (button === 'cancel') {
        confirm.close();
        return;
      }
      if (button !== 'confirm') return;
      if (!enabled() || busy) return;
      busy = true;
      confirm.draw();
      return (async () => {
        try {
          await ctx.api.answer(chat.ref, option.n, option.label, expectSince);
          toastOf(
            ctx,
            'Sent ' +
              String(option.n) +
              ' · ' +
              xrtext.shortOption(option.label || '') +
              ' to ' +
              name(),
          );
          confirm.close();
        } catch (err) {
          if (err && err.status === 409) {
            toastOf(ctx, 'The agent moved on: the prompt was not answered');
            confirm.close();
            if (typeof chat.refresh === 'function') chat.refresh();
          } else if (err && err.status === 0) {
            busy = false;
            toastOf(ctx, 'offline');
            confirm.draw();
          } else {
            busy = false;
            toastOf(ctx, (err && err.message) || 'Answer failed');
            confirm.draw();
          }
        }
      })();
    },
  };

  chat._confirm = confirm;
  if (typeof ctx.registerPanel === 'function') ctx.registerPanel(confirm, 'confirm');
  confirm.draw();
  // the 600 ms before Confirm is enabled are shown as a bar filling the disabled button (overlay uniforms, no repaint)
  if (typeof panel.setBar === 'function') panel.setBar('confirm', shownAt, 600);
  const wait = Math.max(0, 600 - (now() - shownAt));
  if (typeof setTimeout === 'function') {
    timer = setTimeout(() => {
      timer = null;
      if (!closed) confirm.draw();
    }, wait + 10);
  }
  return confirm;
}

export function openNewGroup(ctx, drag) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const baseId = store.newPanelId(Math.random).replace(/^q-/, 'n-');
  const panel = createPanel({ id: baseId, w: 0.7, h: 0.63, kind: 'newgroup', THREE });
  const head =
    typeof ctx.head === 'function'
      ? ctx.head()
      : ctx.scene.head
        ? ctx.scene.head()
        : { pos: [0, 1.6, 0] };
  const hp = (head && head.pos) || [0, 1.6, 0];
  let p = (drag && (drag.at || drag.to || drag.from)) || [hp[0], hp[1], hp[2] - 1];
  if (!Array.isArray(p)) p = [hp[0], hp[1], hp[2] - 1];
  if (typeof clampPanel === 'function') {
    try {
      p = clampPanel(p, hp);
    } catch {
      /* keep drop point */
    }
  }
  const place = logicPlace(p, facing(p, hp));
  if (typeof panel.setPlace === 'function') panel.setPlace(place);
  if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);

  const agentRef =
    drag && drag.id != null ? drag.id : drag && Array.isArray(drag.ids) ? drag.ids[0] : null;
  const at = (drag && (drag.at || drag.to)) || p;
  let closed = false,
    busy = false;

  const group = {
    panel,
    name: 'New group',
    place,
    setName(text) {
      const v = String(text ?? '').trim();
      if (v) group.name = v.slice(0, 40);
      group.draw();
    },
    draw() {
      if (closed) return;
      if (typeof panel.draw === 'function')
        panel.draw(
          newGroupSpec({ name: group.name, agent: agentRef || '', busy }, panel.measureFn),
        );
    },
    close() {
      if (closed) return;
      closed = true;
      if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(baseId);
      if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(baseId);
    },
    press(button) {
      if (closed) return;
      if (button === 'cancel') {
        group.close();
        return;
      }
      if (button !== 'create' || busy) return;
      busy = true;
      group.draw();
      return (async () => {
        try {
          const res = await ctx.api.newGroup(group.name);
          const gid = res && res.group && res.group.id ? res.group.id : res && res.id;
          if (!gid) throw new Error('no group id');
          if (agentRef) {
            try {
              await ctx.api.moveAgents([agentRef], gid);
            } catch (err) {
              toastOf(ctx, (err && err.message) || 'Could not move the agent');
            }
          }
          if (typeof ctx.layoutOp === 'function') {
            ctx.layoutOp({ op: 'place-group', gid, place: logicPlace(at) });
          }
          group.close();
        } catch (err) {
          busy = false;
          toastOf(ctx, (err && err.message) || 'Could not create the group');
          group.draw();
        }
      })();
    },
  };

  if (typeof ctx.registerPanel === 'function') ctx.registerPanel(group, 'newgroup');
  group.draw();
  return group;
}

// every id of the three panels, all still dispatching (chat.press / confirm.press / group.press accept them as before; the chat's
// Close moved from the dock to the header, the Continue chip hides while the agent works but still answers). Patterns are regular expressions.
export const ID_TABLE = {
  chat: {
    kept: ['close', 'mic', 'send', 'clear', 'continue', 'up', 'down', 'opt-\\d+'],
    retired: [],
  },
  confirm: { kept: ['cancel', 'confirm'], retired: [] },
  newgroup: { kept: ['cancel', 'create'], retired: [] },
};

// ---- FIT_CASES (tests/js/fit-chat.test.mjs): the worst strings of the chat, confirm and new-group panels --------------------------------------
const fitCase = (id, kind, w, h, build) => ({
  id,
  kind,
  w,
  h,
  check: (measure) => {
    const H = Math.round((T.LW * h) / w),
      spec = build(measure);
    return fit(spec, { H, kind, measure, ux: true });
  },
});

const L_NAME = 'Wmwmwmwm-'.repeat(8).slice(0, 64),
  L_HOST = 'box1-workstation-long-name',
  L_PATH = '/home/alice/' + 'very-long-directory-name/'.repeat(5);

const L_PATH2 = '/home/alice/' + 'very-long-directory-name/'.repeat(2);

const L_OPT = 'No, and tell Claude what to do differently (esc)';

const base = {
  title: L_NAME,
  sub: 'claude · ' + L_PATH,
  badge: { colour: '#7aa2f7', kind: 'claude', state: 'needs_permission' },
  host: { text: L_HOST, colour: '#7aa2f7' },
  chip: { text: 'needs permission', colour: '#ff6b6b' },
  draft: 'a draft',
  placeholder: 'Message claude…  (hold A/X to talk)',
  voiceOn: true,
  focused: true,
};

const permOpts = (labels) => labels.map((label, i) => ({ n: String(i + 1), label }));

const q9 = Array.from({ length: 9 }, (_, i) => ({
  n: String(i + 1),
  label:
    'Option number ' +
    (i + 1) +
    ': ' +
    'the quick brown fox jumps over the lazy dog '.repeat(2).slice(0, 56),
}));

export const FIT_CASES = [
  fitCase('chat-permission-real', 'chat', 0.9, 1.125, (m) =>
    chatSpec(
      {
        ...base,
        prompt: {
          kind: 'permission',
          text: 'Bash command\n\n  git status && git log --oneline -n 20\n\nDo you want to proceed?',
          options: permOpts([
            'Yes',
            "Yes, and don't ask again for git commands in /home/alice/projects/example",
            L_OPT,
          ]),
        },
      },
      m,
    ),
  ),
  fitCase('chat-permission-long', 'chat', 0.9, 1.125, (m) =>
    chatSpec(
      {
        ...base,
        held: true,
        prompt: {
          kind: 'permission',
          text: 'x'.repeat(4000),
          options: permOpts([
            'Yes, allow this one time for ' + L_PATH2,
            "Yes, and don't ask again for " + 'commands in ' + L_PATH2,
            L_OPT + ' ' + L_PATH2,
          ]),
        },
      },
      m,
    ),
  ), // longer than two lines would be cut: the confirm panel then carries the whole text
  fitCase('chat-question-9x80', 'chat', 0.9, 1.125, (m) =>
    chatSpec(
      {
        ...base,
        chip: { text: 'waiting', colour: '#ffb020' },
        prompt: {
          kind: 'question',
          text: 'Which of these should I do first? ' + 'Think about it. '.repeat(30),
          options: q9,
        },
      },
      m,
    ),
  ),
  fitCase('chat-question-banner', 'chat', 0.9, 1.125, (m) =>
    chatSpec(
      {
        ...base,
        banner: 'Agent gone · dead · offline',
        prompt: { kind: 'question', text: 'Pick one', options: q9.slice(0, 4) },
      },
      m,
    ),
  ),
  fitCase('chat-plain', 'chat', 0.9, 1.125, (m) =>
    chatSpec({ ...base, chip: { text: 'working', colour: '#5ad19a' }, draft: '' }, m),
  ),
  fitCase('chat-offline-gone', 'chat', 0.9, 1.125, (m) =>
    chatSpec(
      {
        ...base,
        banner: 'Agent gone · dead · offline',
        chip: { text: 'offline', colour: '#ff6b6b' },
        dis: true,
        voiceOn: false,
      },
      m,
    ),
  ),
  fitCase('confirm-300', 'confirm', 0.7, 0.63, (m) =>
    confirmSpec(
      {
        name: L_NAME,
        text: 'Bash command\n' + 'long command text '.repeat(40),
        option: { n: '2', label: "Yes, and don't ask again for " + 'x'.repeat(280) },
        on: true,
      },
      m,
    ),
  ),
  fitCase('confirm-busy', 'confirm', 0.7, 0.63, (m) =>
    confirmSpec(
      { name: L_NAME, text: 'short', option: { n: '1', label: 'Yes' }, on: false, busy: true },
      m,
    ),
  ),
  fitCase('newgroup-80', 'newgroup', 0.7, 0.63, (m) =>
    newGroupSpec({ name: 'G'.repeat(80), agent: 'host/' + L_NAME }, m),
  ),
];
