# Behaviour worth knowing

What the headset does in edge cases, including limits that are known and kept.

## Plugins

- Without other plugins there is no voice, no room kind, no room mode and no probe of its own: the Objects page lists
  the six debug shapes and the Tuning panel only the headset's own pages.
- A room may hold objects of a kind whose plugin is not installed. They are not drawn, listed, grabbed by "Align by
  hand" or removed by "Remove all"; a save keeps them as stored, and a request that makes or changes one is refused
  (400 `bad objects`).
- A plugin callback that throws, or returns a promise where a value is expected, counts as no answer.
- A failing gallery page is shown as "No page / This page could not be drawn.".
- The start page names the plugins whose headset bundle did not load.
- Buttons from `xr.actions` and pages from `xr.menu_pages` appear only when a plugin adds one.
- Without a dictation provider every microphone control says that voice is off. "Enable microphone" on the start page is
  there only when a bundle of the page asks for the microphone.

## Agents

- A question is answered part by part: an option or a typed text answers the first part. A question with several
  answers to choose, or with another required part, says "Answer this one on the phone or desktop".
- A permission prompt is answered only by the confirm panel's button. When the prompt has changed, the panel closes and
  the chat is read again.
- An agent or a project dropped on the sphere of ungrouped agents goes back to where it was: the headset does not take an
  agent out of its group.

## Settings and labels

- `host_prefixes` and `host_suffixes` cut the first matching beginning and the first matching ending from a host name on
  labels; a name is kept whole when nothing would be left. A change counts from the next server start.

## Saving

- A change of the layout whose request is lost with the network is kept in the page and sent with the next change, on
  reconnecting or on leaving.
- A room save that fails for any reason but a conflict (no network included) is tried again every 5 s without end; each
  failure that is not a lost network shows a toast.
- A saved tuning value with a key that no installed table has is dropped; a plugin's value outside its range is clamped.
- At most 8 layouts, 6 panels in a layout and 12 rooms.
- A layout file that is not JSON is renamed to `web-xr.json.corrupt-<time>` when read; a file written by a newer version
  reads as empty and is not overwritten.

## What the headset sends

- A probe report is at most 32 KB. A block a probe of a plugin adds is dropped first when it is too large.
- A report holding NaN or infinity is refused.
- At most 4 movesets per report, each up to about two minutes and 3700 rows; a screenshot is at most 600 KB, 12 a
  minute for each device.
- `orberad xr` replaces control, bidi-override and surrogate characters in what it prints.

## Known quirks

- The wizard may answer "Hold still" after a frame hitch; press again.
- A hand that holds a panel still lights up the sphere its ray crosses.
- The Room page shows "Leave mode" when no mode is on.
- A chip with a colour dot and a very short label can be cut off at small zoom.
- Some labels of the widget gallery are very dim, and its ninth and later pages stand partly behind the hint bar.
