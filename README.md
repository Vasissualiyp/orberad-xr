# Headset plugin for orberad

<img src="docs/orberad.svg" align="right" width="72" alt="The logo of Orberad">

Shows your fleet of coding agents as a WebXR space: groups as spheres, agents inside them, chats and rooms around you.
You point at an agent to open its chat, grab and throw the spheres, and answer what needs you, with the headset on.

It is a plugin of orberad: it adds the page `/x/xr/` (also "Headset" under More) and the command
`orberad xr`.

## What you need

- orberad with interface 1.13 or newer, tmux and Python 3.11 or newer on the server. Tested with interface 1.15
  (orberad commit 6222f78).
- In the headset: a browser with WebXR (`immersive-ar` or `immersive-vr`) and WebGL2.
- **HTTPS.** Browsers offer WebXR only to a secure page: `https://`, or `http://localhost` on the server's own machine.
  orberad's `docs/deploy/README.md` shows the ways to reach your server that way.

Without a headset you can use the desktop preview (below).

## Install

```
orberad plugin add ./orberad-xr
orberad web restart
```

`add` takes a directory (a clone of this repository, linked) or a git address; it shows what the plugin declares and
asks before it adds anything. If no web server runs yet, start one with `orberad web serve` instead of `restart`.

Then open your server in the headset's browser, pair it (`orberad web pair` on the server prints the code) and go to
**More > Headset**, or to `/x/xr/`. Press Enter AR or Enter VR.

## The desktop preview

The same view in a desktop browser: "Desktop preview" on the start page, or `/x/xr/?preview=1`. To try it on a made-up
fleet, without any agent:

```
orberad web serve --fixture
```

The mouse is the ray: click is the trigger, right-drag the grip, the wheel scrolls (with Shift as if the trigger were
held). Typing goes into the focused chat, Enter sends it, Space is push to talk, Shift+R recentres, Esc cancels, and
the arrow keys look around.

## In the headset

The menu has the chats and panels, Tuning (sliders for hands, grabbing and text, saved for each device) and Debug. Panels
and spheres are moved with the grip and resized with both grips.

**Rooms** (menu > Room, in AR): a room is calibrated by touching two or three real corners with a controller tip, or
aligned by hand, and then keeps the menu, the panels and its objects where you left them. Other plugins add kinds of
room objects with their layers and room modes.

**Recording and screenshots:** the menu records your movements (movesets) and takes screenshots after a countdown; they
go to the server with the next report ("Send report").

A device that may only look can view everything and change nothing.

## Settings

In the Settings page, or in the config file; a change counts from the next server start.

```toml
[plugins.xr]
host_prefixes = ["lab-"]
host_suffixes = [".local"]
probes_keep = 20
movesets_keep = 30
shots_keep = 30
```

- `host_prefixes`, `host_suffixes`: plain texts (at most 8, each at most 32 characters) cut from the start and the end
  of host names on labels. Empty by default.
- `probes_keep`, `movesets_keep`, `shots_keep`: how many probe reports (20), movesets (30) and screenshots (30) stay on
  disk; 1 to 200. The oldest go first, and only files the plugin wrote are removed.

## What the headset sends

The start page can send a probe report (what the browser and headset can do, a short debug log), movesets and
screenshots. Only the owner can send them; they are kept in the plugin's state directory and no web route gives them
back. Read them on the machine that runs the server:

```
orberad xr ls
orberad xr show ID
orberad xr rooms
orberad xr room ID
orberad xr probes -n 5
orberad xr movesets -n 5
orberad xr moveset ID_OR_NAME --raw
orberad xr shots -n 5
orberad xr shot last
orberad xr shot last -o shot.jpg
```

`orberad xr` alone lists the layouts; `--json` works with each. `shot` takes an id, a name or `last`, and writes a
picture only with `-o`.

## Privacy and security

The plugin reaches no network and runs no program; it keeps its files in its own state directory. It asks the browser
for the immersive session, and nothing else: the microphone or the camera only when another plugin's headset page needs
them. Answering a permission prompt or ending an agent goes through the confirm panel to orberad's own routes.

## Limits

- A question with several answers to choose, or with several required parts, is answered on the phone or desktop.
- At most 8 saved layouts, 6 panels in a layout and 12 rooms.
- A room that cannot be saved is tried again every 5 s until it can.

More in [docs/behaviour.md](docs/behaviour.md).

## Development

The tests need orberad of interface 1.14 or newer, installed with its `[dev]` extra in the active environment:

```
python -m pytest
python -m pytest -m "not e2e"
node --test tests/js/*.test.mjs
ORBERAD_CORE=/path/to/orberad scripts/check full
```

The first runs everything, browser tests included (those alone take about an hour and three quarters); the second leaves
the browser out; the third tests the browser code alone. `scripts/check` also runs the linters: ruff from the environment, eslint and prettier from the
`node_modules` of the checkout named by `ORBERAD_CORE`. The browser tests need the Playwright browsers of `nix develop` in
orberad; without them they are skipped. On a shared machine run one node or browser run at a time.

`XR_GOLDENS=1` compares panel pictures with a local baseline in `tests/e2e/golden/` (text is drawn with the machine's
fonts, so none is committed). `python -m e2e.shots_xr OUTDIR`, run from `tests/`, writes screenshots of the preview to
look at. How the code is laid out: [docs/design.md](docs/design.md).

## For other plugins

A plugin can add a room kind, a room mode, a menu page, a panel kind, Tuning sliders, a probe, a button, a dictation
provider, server events and gallery pages. It writes `xr = ">=0.1,<1"` under `[requires]` (or `[optional]` when it also
works without the headset) and needs no change here. Every item belongs to the plugin that contributes it; an item that
claims another owner is refused.

### How an adapter is loaded

The page `/x/xr/` has the surface `xr.page`. Core imports the bundles of other plugins on that surface and calls their
`register(sdk)` before the points are frozen:

```python
from orberad.kernel.contrib import AssetBundle

api.points.contribute("core.assets", AssetBundle("my-plugin", str(STATIC), entries=("xr.js",), surface="xr.page",
                                                 permissions=()))  # e.g. ("microphone",) for a recorder
```

```js
// static/xr.js of the adapter: runs on the headset page only
import * as xr from '@plugin/xr';

export function register(sdk) {
  sdk.points.contribute('xr.room_kinds', {
    kind: 'plant',
    plugin: 'my-plugin',
    menu: 'Plants',
    load: () => import('./plantlayer.js'),
  });
}
```

`register` runs once, before the scene exists. It only contributes items: no DOM, no session, no network. Items are
plain objects; their functions are called later, each inside a `try`. A contribution to an unknown point, a duplicate
key or a key of the wrong form throws, and the start page names the plugin among those that failed.

### Browser points

Keys are unique per point. An id is `^[a-z][a-z0-9-]{0,39}$` unless said otherwise. Callbacks run on the page's one
thread, inside a frame or an input event: keep them short (a frame is 11 ms at 90 Hz).

#### `xr.room_kinds` (key `kind`)

A kind of object in a room. The room stores the objects; the kind's layer draws them, picks them and reacts to input.

| field | meaning |
|---|---|
| `kind` | `^[a-z][a-z0-9]{1,15}$`, not `cube axes ruler grid pillar pin`: the kind stored in the room |
| `plugin` | the id of your plugin: `attach` and `api.flags` get its `x[<plugin>]` |
| `menu` | the label on Room > Objects, at most 40 characters |
| `load` / `create` / `module` / `owner` | one is required: a lazy import of the layer module, the factory itself, the module's URL, or the kind whose layer draws this one too |
| `radius` | pick radius in metres before the layer answers `pick` (default 0.1) |
| `needsAligned` | only offered in an aligned room |
| `mode` | the room mode (`xr.modes`) in which its objects show |
| `sym` | icon name of its row |
| `faceUser` | a new object turns to face the user |
| `max`, `label` | most objects of this kind in a room, and what the "Up to N" text calls them |
| `defaultExt(objects)` | the data (`ext`, a JSON object, at most 2 KB) of a new object; without it only `beginPlace({ext})` and `addObject(pos, {ext})` can make one |
| `attach(flags)` | true loads the layer when the rooms attach (it gets `{kind: 'attach'}`) |
| `bounds(obj)` | `{min, max}` local metres, the box used to grab the object |
| `alignSkip(o)` | this object is never a target of aligning by hand |
| `guardWrite(before, after, why, log)` | asked before every room write; a text refuses it and is shown |

The module of `load` or `module` exports `createKindLayer(api)` (or is that function).

**The layer.** Every method is optional. All but `openPage` and `hostPage` are synchronous: a promise counts as no
answer. `pick` needs a string `id` and a finite `dist`.

| method | when | returns |
|---|---|---|
| `sync(objects, ctx)` | the room's view is refreshed: after a change of its objects, transform or mode, and up to once a frame, so do little when nothing changed; `ctx = {T, aligned, mode}`, an object is `{id, kind, n, pos, rot, label, ext, …}` in room coordinates | |
| `pick(origin, dir)` | while the room is aligned by hand: which object a grip along this ray (in the space of `parent`) takes; at other times test `info.ray` of `onInput` yourself | `{id, dist, point}` or null |
| `onInput(ev, info)` | an input event: `ev.t` is `hover`, `tdown`, `tup`, `select` (the trigger was pressed and let go), `squeezestart` or `squeezeend`, in a mode also `ptt` and `stickclick`; `ev.hand` is `left`, `right` or `mouse`; `info = {ray, blocked(), scenePick(), now}`, where `blocked()` is true when the ray is on something else | true when used |
| `claimGrip(hand)` | a grip would start on nothing else | true to take it |
| `stickClaim(hand)` | before a stick move is routed | a claim name (not `room-point`, `room-far`); ending in `+click` also takes the click |
| `onStick(ev)` | a stick event of a claim it holds (`{hand, x, y, dt, trig}`) | true when used |
| `onMode(m)` | the room mode changed: its id, `'none'` without one, `'align'` while the room is being aligned; the same id can come twice | |
| `onBack(hand)` | Back while its mode is on | true when used |
| `ghost(obj)` | each frame while an object is placed, with the object as it would be stored; null when it ends | true when the layer draws the preview itself |
| `frame(now, head)` | every frame | |
| `onServer(evt)` | a server event: the data itself (sent by `kind`), `{t, data}` (sent by `t`), or `{kind: 'attach'}` | |
| `openPage()` | its Objects row was pressed | |
| `hostPage()` | the menu panel hosts its page | `{id, spec(), press(b), hide()}` |
| `hook()` | a test reads it | JSON |
| `perf()` | every 5 s | `{line, data}` for the debug log and the probe report |
| `button(action, hand, phase)` | an action of its mode's table fired (`press`, `hold`, `release`) | true when used |
| `bindings()`, `labels()` | the button clues ask | the table or `{action: text}` in force now, or null |
| `dispose()` | the rooms detach | |

**`api`**, one for each kind (`parent`, `objects`, `beginPlace` and `addObject` are bound to it):

- drawing: `THREE`, `parent` (a group in the session's reference space: the layer applies `ctx.T`, room to session,
  itself), `scene` (with `setRayStop(hand, p)` and `rayStop(hand)` to end a beam on your object), `xrSession`, `mode`
  (`'ar'`, `'vr'`, `'preview'`), `ro`, `flags`, `voice`
- reading: `log`, `toast`, `now`, `head`, `view`, `controllers`, `rayForHand`, `handIdle`, `room`,
  `objects`, `status`, `aligned`, `T`, `toRef`, `toRoom`, `uiPlace`, `scenePick`, `nearPanel`, `panelRayDist`,
  `alignLine`, `roomBytes`
- changing: `addObject(pos, {ext, label, rot})`, `updateObject(id, {ext, label})`, `moveObject(id, pos, rot)`,
  `removeObject(id)`, `beginPlace({ext, label, clamp, onDrop})` (positions in room coordinates), `cancelPlace`,
  `placing`, `addObjects`, `batch`
- modes and pages: `roomMode`, `setMode`, `exitMode`, `modeBack`, `openRoomMenu`, `hostPage`, `hostBack`, `hostClose`,
  `hostShown`, `hostPanel`, `hostPress`, `hostDraw`, `hostPlace`
- hands and panels: `startHand` (align by hand), `pulse(hand, strength, ms)`, `registerPanel(obj, kind)`,
  `unregisterPanel(id)`

`T()` is the transform from the room to the space of `parent`, or null in a room that is not aligned; `toRef(p)` and
`toRoom(p)` apply it to a point. Rays, `controllers()` and the `head` that `frame` gets (`{pos, yaw}`) are in the space of `parent`; `head()` is measured
from the user's home, and `localToWorld(api.head().pos, api.view())` moves it there.

An object of a kind that no plugin names is kept and written back unchanged.

**A panel of a layer** is a canvas panel in the scene plus an object that answers for it:

```js
const panel = xr.createPanel({ id: 'plant-card', kind: 'plant-card', w: 0.4, h: 0.5, THREE: api.THREE }); // metres
const card = {
  panel,
  place: xr.spawnPlace(api, 'plant-card'), // the place remembered in this room, else in front of the head
  hidden: false,
  press(button) {}, // the id of a pressed button
  close() {}, // the session ends
};
const H = Math.round((1024 * 0.5) / 0.4); // a page is 1024 units wide
const sections = [{ text: 'Fern' }, { buttons: [{ id: 'water', label: 'Water', style: 'primary' }] }];
panel.draw(xr.ui.page({ kind: 'plant-card', H, title: 'Plants', sections, measure: panel.measureFn }).spec);
panel.setPlace(card.place);
api.scene.addPanel(panel);
api.registerPanel(card, 'plant-card');
// later: api.unregisterPanel('plant-card'); api.scene.removePanel('plant-card'); panel.dispose();
```

A section is an object with one of `text`, `buttons`, `list`, `cards`, `field`, `slider`, `empty` or `more`; the widget
gallery (`/x/xr/?gallery=1`) shows them, `src/orberad_xr/static/debug/gallery.js` has their fields.

#### `xr.modes` (key `id`)

A room mode: while it is on, the room shows that mode's objects, its panel and its band.

| field | meaning |
|---|---|
| `id` | `'none'` is reserved |
| `label`, `colour`, `chip` | the name on the band, its `#rrggbb`, the short word on the wrist |
| `panel` | the panel kind shown while the mode is on |
| `readOnly` | may be entered on a device that only looks |
| `locks` | non-empty: every control of the Room page but "Leave mode" is disabled meanwhile |
| `buttons` | `{'<hand>.<logical>:<gesture>': action}`, e.g. `'R.B:press': 'back'` |
| `labels`, `words` | clue texts, and the words of the legend line, by action |
| `keepMenu`, `reopenPage` | keep the Room panel open when toggling; reopen the page on leaving |
| `stopId` | the band's stop button (default `mode-stop`) |
| `band(opts)` | the band's text, `opts = {crumbs, inside}` |
| `back(st, ev)` | `{st, fx}` for a Back press that is not a placement (default: leave) |

#### `xr.panels` (key `kind`)

| field | meaning |
|---|---|
| `kind` | the kind given to `registerPanel` and `createPanel` |
| `size` | `{min, max}` metres of a two-grip resize (`max` at most 3) |
| `fixed`, `fixedIds` | never resized, and why (a kind, or `{panelId: why}`) |
| `ids`, `idPrefix` | the panel ids of this kind |
| `geom`, `accent`, `spawn` | default width and distance, header colour, spawns clear of open windows |
| `zoomMax` | largest content zoom |
| `icons` | `{name: svgPath}` |
| `aliases` | `{panelId: {of, page}}`: a panel id that is a page of another panel |

#### `xr.tuning` (key `table`)

A table of numbers on the Tuning panel. The server needs the same ranges (below).

```js
{ table: 'PLANTS', values: PLANTS, // your object, changed in place
  rows: [['plants.leafCm', 'leafCm', 1, 20, 0.5, 'Leaf size (cm)', 'Plants']] } // key, field, min, max, step, label, page
```

`table` is `^[A-Z][A-Z0-9_]{1,23}$`; a key is `<prefix>.<field>` with a prefix of your own. A module whose table object
is made later calls `adoptTable(name, obj)`.

#### `xr.probes` (key `id`)

A check of the start page or Debug > Tools whose answer goes with the probe report.

| field | meaning |
|---|---|
| `id`, `label`, `heading`, `sym` | the button and its card |
| `where` | `'page'` (default), `'session'` or `'both'` |
| `when(session)` | offered at all (`session.x[<plugin>]` has the server's session field) |
| `choice` | `{label, options: [[value, text]], default}` shown before the button |
| `run(ctx)` | `async => {result, summary}`, `ctx = {fetch, mediaDevices, gl, xrSession, session, choice}` |
| `keepLog` | debug log tags that outlive the trimming of the log |

`result` is JSON; the server keeps it under the probe's id within the report's 32 KB.

#### Other browser points

- `xr.actions` (`id`): `{id, label, sym, where, when(ctx), run(ctx)}`, `where` is `'menu'`, `'tools'` or
  `'mode:<mode id>'`; `ctx = {toast, log, openPanel(kind), mode, ro}`.
- `xr.menu_pages` (`id`): `{id, label, sym, when(), page()}`; `page()` answers `{id, spec(measure), press(b), hide()}`,
  shown in the main menu panel.
- `xr.dictation` (`id`; the first item is used): `{id, on(session), create({onText, onState, now})}`; `create` answers
  `{held, busy, busyTarget, target, level, partial, start(target), stop(), cancel()}`. `target` is `{chat: ref}`,
  `{field: id}` or `{kind, field}`; `onText(text, why)` gives the text of one take (`why` is `''`, `'silence'`,
  `'dropped'` or an error). The headset puts it into the draft or the field and never sends.
- `xr.server_events` (`name`): `{name: 'x.<plugin>.<event>', kind, t, handle(data)}`. With `kind` the data goes to that
  kind's layer (`onServer`), with `t` to every loaded layer, else to `handle`.
- `xr.gallery` (`id`): `{id, label, page(st, measure, long)}`, a page of the widget gallery.
- `xr.fit_cases` (`id`): `{id, kind, w, h, spec(measure)}` or `check(measure)`: a layout your tests check with
  `checkCase` of `tests/js/fitkit.mjs`.

### Server points

```python
from orberad_xr.points import RoomKind, SessionField, TuningRange

api.points.contribute("xr.room_kinds", RoomKind("my-plugin", "plant", check_ext=check, max_bytes=2048))
api.points.contribute("xr.tuning", TuningRange("my-plugin", "plants.leafCm", 1, 20))
api.points.contribute("xr.session_fields", SessionField("my-plugin", lambda ctx: {"on": True}))
```

- `RoomKind(owner, kind, check_ext=None, max_bytes=2048, check_room=None)`: the room store takes objects of `kind` only
  when a plugin registered it. `check_ext(ext) -> dict` cleans one object's data or raises `ValueError`;
  `check_room(rows, by_kind)` then sees all objects of the kind together and may change their `ext`, or raises. A
  failure answers 400. Both run while the room is locked: keep them quick.
- `TuningRange(owner, key, lo, hi)`: saved values of `key` are clamped into the range; unknown keys are dropped.
- `SessionField(owner, fn)`: `fn(ctx) -> dict` (`ctx.device`, `ctx.read_only`; at most 1 KB of JSON, no secrets) is
  added to the listing as `x[owner]` and reaches the layers as `api.flags`. It runs on every listing.

The bus event is `xr.changed` `{"kind", "id", "rev", "device"}` (in browsers `x.xr.changed`).

### The kit: `@plugin/xr`

| export | what |
|---|---|
| `apply`, `applyRot`, `IDENTITY`, `invert` | rigid transforms `{q, t}` |
| `farStick`, `farPoint`, `pointStick`, `rayPickPoint` | far pointing with the stick |
| `localToWorld` | local offset to world position |
| `stickStep` | the four-sector stick grammar |
| `GRAB`, `grabBegin`, `grabFollow`, `poseOk` | a rigid carry |
| `pgrab`, `scale` | the one-hand panel grab, two-hand pinch maths |
| `createPanel`, `setGlyphDrawer`, `createLabelAtlas`, `sharpMaterial`, `canvasLost` | canvas panels and label atlases |
| `ui`, `theme`, `addIcons`, `FONT` | the panel page builder, design tokens and icons |
| `rasterFor`, `getPpd`, `clampZoom`, `stickZoom`, `percent` | texture sizes and content zoom |
| `get`, `post` | JSON calls with the session's CSRF header (call only your own plugin's routes) |
| `mark` | a timing mark in the debug log |
| `spawnPlace`, `collapseSpec`, `createPageStack`, `bandSpec`, `modeStyle` | a mode's palette and band, a Back stack of pages |
| `adoptTable` | see `xr.tuning` |

### Six kinds of adapter

| a plugin that adds | takes from here | takes from its own base plugin |
|---|---|---|
| voice | `xr.dictation`, a bundle with `permissions=("microphone",)`, `mark` | a recorder and speech to text |
| home automation | `xr.room_kinds` with a mode, `xr.modes`, `xr.panels`, `xr.tuning`, `xr.server_events`, `xr.session_fields`, hosted pages | the list of devices, their state, a route a person calls |
| an inventory in rooms | `xr.room_kinds` with `guardWrite` and `alignSkip`, server `RoomKind`, `xr.modes`, the grab and stick kit | places and items |
| a job queue | `xr.room_kinds`, a `readOnly` mode, `xr.panels` with zoom, `stickClaim`, `xr.server_events` | the jobs and their changes |
| a packing flow | `xr.actions` on a mode's band, `xr.dictation` through `api.voice`, panels | its own routes for writing |
| photographs | `xr.probes`, a bundle with `permissions=("camera",)`, `xr.panels` with `aliases` | where the pictures go |

## Licence

AGPL-3.0-or-later, see [LICENSE](LICENSE). The page draws with three.js r170 (MIT), kept unchanged in
`src/orberad_xr/static/vendor/`; vendored files keep their own licence, see [THIRD_PARTY.md](THIRD_PARTY.md).
