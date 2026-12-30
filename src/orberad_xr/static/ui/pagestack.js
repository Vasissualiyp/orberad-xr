// The page stack of one menu-entry panel (Room > a kind's page > Back is the same panel). Pure: no scene, no DOM.
// push(name) goes into a sub page (a name already on the stack pops back to it, so "‹ Room" never grows the stack),
// back() pops to the parent (false at the root: the caller closes the panel), reset(root) starts a fresh visit.
export function createPageStack(root = 'room') {
  let list = [root];
  return {
    top: () => list[list.length - 1],
    root: () => list[0],
    depth: () => list.length,
    list: () => list.slice(),
    reset(r = list[0]) {
      list = [r];
      return list[0];
    },
    push(name) {
      const i = list.indexOf(name);
      if (i >= 0) list = list.slice(0, i + 1);
      else list.push(name);
      return list[list.length - 1];
    },
    back() {
      if (list.length < 2) return false;
      list.pop();
      return list[list.length - 1];
    },
  };
}
