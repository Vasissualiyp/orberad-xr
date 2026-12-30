# How the headset mode is built

For people who change this plugin. What other plugins may use is in the README, "For other plugins"; what the headset
does in edge cases is in [behaviour.md](behaviour.md).

## Folders

The page's code is in `src/orberad_xr/static/`. Imports only go down this list. Two dynamic imports go up, on purpose:
`page/hello.js` loads `ctl/start.js` when a session or the preview starts, and `ctl/roomwire.js` loads the rooms when
the listing has a room.

| folder | responsibility |
|---|---|
| `vendor` | three.js (MIT, its licence beside it) |
| `kernel` | the points registry, network, debug log and crash notes, performance counters, sizes and speeds, colours, alignment thresholds |
| `math` | quaternions and poses, billboards, the glide of a moved thing, target order |
| `grab` | grabbing and moving: rigid carry, panel grab, gravity, pull and arc, jitter, tip pick, throw, swim, two-hand zoom, immersion, spin, springs, relax, fold |
| `input` | controller input: the input state machine and its rules, hand binding, button tables, the menu gesture, stick grammar, scroll, haptics, clue positions, the movement recorder |
| `ui` | the panel toolkit: theme, text, markdown, the page builder, canvas panels, sizes, zoom, feedback, placement of new windows |
| `fleet` | the fleet model: layout of spheres, the scene model, the store of fleet and layout operations, physics, labels, workspace |
| `scene` | the three.js scene: build, backdrop, rays, hover and ghosts, panels and wrist, picking, bodies, labels, layers, shaders, screenshots |
| `chat` | the chat, permission confirm and new group panels |
| `tuning` | the Tuning table and its rows |
| `kinds` | room kinds and their host, room modes, a mode's palette, the dictation adapter |
| `rooms` | room maths, the calibration wizard, the store, hand alignment, the room layer, the room menu and the room controller |
| `menu` | the menu in space, the debug and tuning panels, movesets and screenshots pages |
| `debug` | Debug > Tools, the clue position panel, the widget gallery |
| `ctl` | the controller: start and wiring, and one file per topic (chats, grabs, hands, zoom, frame loop, ...) |
| `page` | the start page: boot, capability probe, buttons, entering a session |

`xr.js` is the entry of the page's bundle and the kit for other plugins; `app.js` is the headset's entry in the main app
(a page under More and a command).

Files over the size limit have no natural seam and are listed with their reason in `scripts/size-allow.txt`.

## Context objects

A large controller is a set of modules that share one context object, passed first to each function (`f(ctx, ...)`); a
function handed out as a value is `bound(ctx, f)`, cached per pair so that its identity holds.

| ctx | holds | 
|---|---|
| `ctl` | the controller of a session or the preview: parameters, layout, preferences and tuning, chats and toasts, panel grabs, hands, input, stream, rooms handle, frame loop, cleanups |
| `scn` | the three.js scene: renderer, camera, fleet meshes and atlases, rays, hover, panels, bodies, labels, layers |
| `rc` | the room controller: host hooks, room and status, saving, markers and anchors, stage, tips and calibration, objects and placing, menu, modes, the room api of kind layers |
| `pn` | one canvas panel: canvas, texture, layers, hover and tips, zoom, the handle's methods |
| `ly` | the room layer: meshes, labels, markers, anchors, ghost |

## The page and its start

- `GET /x/xr/` (any signed-in device) answers `pages.document(req, "xr.page", "Headset", boot={"xr": listing})`.
  `page.py` is the one module that builds the page. Query parameters: `?preview=1` (desktop preview), `?hello=1` (a
  test scene), `?preview=1&gallery=1` (the widget gallery), `?lite=1`, `?bare=1` and `?camera=1` (rendering checks).
- Core's document has an empty `<div id="app">` and links no core style sheet: `page/main.js` builds the start page
  with `createElement`, and `xr.css` is the bundle's only style.
- Core's content security policy applies: no `style` attribute in HTML text, no `eval`; `element.style` from code is
  allowed; every request goes to the same origin.
- `page/main.js` calls `startPage`, which defines the points, lets other plugins' headset bundles register and calls
  `boot()`; the controller reads their `xr.tuning` tables before the saved slider values. The page does not open core's event stream at start (`sse: false`): the
  controller opens it with its watch list once the scene exists.
- Order: start page, capability probe, buttons, then on Enter: `requestSession`, scene, controller (fleet, groups,
  listing, stream, layout, rooms when there is one), frame loop. The preview runs the same controller without a session.

## Server

`src/orberad_xr/`, one owner and one store.

| module | what |
|---|---|
| `__init__.py` | the contributor: routes, page, assets, settings, CLI, points, event `xr.changed`, rate category `xr` |
| `points.py` | the server points `xr.room_kinds`, `xr.tuning`, `xr.session_fields` and their checks |
| `store.py` | the layout file, limits, atomic writes |
| `layouts.py` | saved layouts and their fields |
| `rooms.py`, `roomfields.py`, `roomobjects.py` | rooms, their calibration and objects |
| `tuning.py` | the ranges of the Tuning sliders |
| `probes.py`, `movesets.py`, `shots.py` | probe reports, recorded movements, headset screenshots |
| `routes.py`, `page.py` | the routes under `/api/x/xr/` and the page |
| `settings.py` | the settings and the listing that carries them |
| `cli.py`, `clitext.py` | `orberad xr` |

Layouts, tuning and rooms are one JSON file (`web-xr.json`) in the plugin's state directory; probe reports
(`xr-probes.jsonl`), movesets (`xr-movesets/`) and screenshots (`xr-shots/`) are files of their own beside it.

Routes: `GET /api/x/xr/` (the listing, any signed-in device) and, for the owner only, `POST` on `layouts`,
`layouts/{id}`, `layouts/{id}/delete`, `active`, `tuning`, `probe`, `shot`, `rooms`, `rooms/{id}`,
`rooms/{id}/delete`, `room`, `room-forget`. Every write of layouts, tuning or rooms publishes `xr.changed`
`{"kind", "id", "rev", "device"}`. An id that does not match its pattern is 404, an old `expect_rev` is 409 with the
current value, an unknown body key is 400, a body over its cap is 413.

## Who may do what

A signed-in device that may only look gets the page and the listing (layouts, tuning, rooms, the host word settings,
session fields). It gets no probe report, log, moveset or screenshot: those are read on the server's machine with
`orberad xr`, and no route gives them back. It may start the preview or a session read only; a write answers 403.

xr has no route of its own that answers a prompt or ends an agent. Both go to core's routes, which only a person may
call; the page sends them only from its confirm panel. Push to talk only fills the draft; sending is a separate press.

## Fleet data

`fleet/view.js` translates what core sends into the shapes the headset's logic uses; `fleet/store.js` calls it where it
reads an answer or a stream frame. A value that is not core's passes through unchanged. `tests/test_core_shapes.py`
keeps the test data of that translation equal to what core's code builds.

- The colour of an orb and the state of a chat are the card's `word`; the list group is made from it (an agent in error
  is under "Needs you").
- A dismissed agent is left out.
- A group's colour is computed from its colour number (`kernel/colour.js`); a machine without a colour is grey.
- The ungrouped circle is `_ungrouped` in the headset (core calls it `__none`). Core does not store "ungrouped": the
  request for it hands the agent back to the grouping rules. No gesture sends it: a drop there does nothing.

## Names

Layout ids are `x-xxxxxxxx`, panel ids `q-xxxxxx`, room ids `r-xxxxxxxx`, object ids `o-xxxxxx`, anchor ids
`a-xxxxxx`. A moveset row is 31 integers. Browser storage keys start with `xr-`.
