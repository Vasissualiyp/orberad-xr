// The headset page seen from the main app: a page under More and a command, both of which lead to
// /x/xr/.
const PAGE = '/x/xr/';

function view(el) {
  const link = el.ownerDocument.createElement('a');
  link.href = PAGE;
  link.textContent = 'Open headset mode';
  link.setAttribute('data-testid', 'xr-open');
  el.append(link);
  return { update() {}, focus: () => link.focus(), destroy: () => link.remove() };
}

export function register(sdk) {
  sdk.points.contribute('core.pages', {
    id: 'xr',
    title: 'Headset',
    icon: 'XR',
    route: '/app/x/xr',
    section: 'more',
    load: async () => view,
  });
  sdk.points.contribute('core.commands', {
    id: 'xr.open',
    label: 'Headset mode',
    scope: 'global',
    palette: 'headset',
    run: () => location.assign(PAGE),
  });
}
