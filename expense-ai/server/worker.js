// Entry for "advanced mode" Pages (dashboard zip upload): API on /api/*, everything else is static.
import { handle } from './router.js';
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    return pathname === '/api' || pathname.startsWith('/api/') ? handle(request, env) : env.ASSETS.fetch(request);
  },
};
