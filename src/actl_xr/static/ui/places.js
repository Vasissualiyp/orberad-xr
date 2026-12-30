import { D, LIMITS } from '../kernel/dims.js';
import { facing, place, r4 } from '../math/geom.js';

const CHAT_SLOT_ORDER = [0, -1, 1, -2];

// Where the n-th chat of a head pose goes: 1.2 m away, slots 42 deg apart (right first), 0.3 m above the eyes so the panel's lower edge
// clears the platters and a controller ray can still reach them from below; facing the head.
export function chatSlot(headPos, headYaw, index = 0) {
  const hp = Array.isArray(headPos) ? headPos : [0, D.eye, 0];
  const i =
    ((Math.floor(Number(index) || 0) % CHAT_SLOT_ORDER.length) + CHAT_SLOT_ORDER.length) %
    CHAT_SLOT_ORDER.length;
  const yaw = (Number(headYaw) || 0) + (CHAT_SLOT_ORDER[i] * D.chatSlotDeg * Math.PI) / 180;
  const p = [
    r4(hp[0] - Math.sin(yaw) * D.chatSlotDist),
    r4(hp[1] + D.chatSlotRise),
    r4(hp[2] - Math.cos(yaw) * D.chatSlotDist),
  ];
  return place(p, facing(p, hp));
}

// The first slot no open panel sits on (within 0.35 m), so a second chat never lands on the first.
export function freeChatSlot(headPos, headYaw, occupied) {
  const taken = (Array.isArray(occupied) ? occupied : []).filter(
    (p) => Array.isArray(p) && p.length === 3,
  );
  for (let i = 0; i < CHAT_SLOT_ORDER.length; i++) {
    const s = chatSlot(headPos, headYaw, i);
    if (!taken.some((t) => Math.hypot(t[0] - s.pos[0], t[1] - s.pos[1], t[2] - s.pos[2]) < 0.35))
      return { index: i, place: s };
  }
  const i = taken.length % CHAT_SLOT_ORDER.length;
  return { index: i, place: chatSlot(headPos, headYaw, i) };
}

// Two-chat state machine: a trigger on an agent focuses its chat when open, else opens one (evicting the least recently focused at max).
export function planChatOpen(open, ref, max = LIMITS.chats) {
  const list = (Array.isArray(open) ? open : []).filter((c) => c && !c.closed);
  const have = list.find((c) => c.ref === ref);
  if (have) return { kind: 'focus', id: have.id, evict: null };
  let evict = null;
  if (list.length >= max) {
    for (const c of list) if (!evict || (c.focusAt || 0) < (evict.focusAt || 0)) evict = c;
  }
  return { kind: 'open', id: null, evict: evict ? evict.id : null };
}
