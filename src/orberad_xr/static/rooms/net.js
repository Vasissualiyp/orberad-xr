import { post } from '../kernel/net.js';

export const roomApi = {
  select: (id) => post('/api/x/xr/room', { id }), // id | 'travel' | null
  create: (name) => post('/api/x/xr/rooms', { name }),
  save: (id, body) => post('/api/x/xr/rooms/' + id, body),
  remove: (id) => post('/api/x/xr/rooms/' + id + '/delete', {}),
  forgetDone: (handles) => post('/api/x/xr/room-forget', { handles }),
};
