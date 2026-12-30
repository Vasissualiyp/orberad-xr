// The entry of the headset page's bundle, `@plugin/xr`: it re-exports the kit that other headset
// plugins use, then starts the page.
import * as theme from './ui/theme.js';
import * as pgrab from './grab/pgrab.js';
import * as scale from './grab/scale.js';
import * as ui from './ui/kit.js';

export { pgrab, scale, theme, ui };
export { localToWorld } from './math/geom.js';
export { apply, applyRot, IDENTITY, invert } from './rooms/room.js';
export { farStick, farPoint, pointStick, rayPickPoint } from './rooms/tip.js';
export { stickStep } from './input/stickaxis.js';
export { GRAB, grabBegin, grabFollow, poseOk } from './grab/grab.js';
export { createPanel } from './ui/panel.js';
export { setGlyphDrawer } from './ui/icons.js';
export { createLabelAtlas, sharpMaterial, canvasLost } from './ui/atlas.js';
export { addIcons } from './ui/theme.js';
export { FONT } from './ui/text.js';
export { rasterFor, getPpd } from './ui/panelsize.js';
export { clampZoom, stickZoom, percent } from './ui/zoom.js';
export { get, post } from './kernel/net.js';
export { mark } from './kernel/diag.js';
export { createPageStack } from './ui/pagestack.js';
export { spawnPlace, collapseSpec } from './kinds/modepal.js';
export { bandSpec, modeStyle } from './kinds/modes.js';
export { adoptTable } from './tuning/tune.js';

import './page/main.js';
