/** Clean-path parsing. The base is a deploy prefix such as /staging. */

export const ROUTE_ROOTS = ['lab', 'learn', 'missions', 'projects', 'parts', 'compare', 'settings', 'p'];

export function cleanPath(pathname) {
  let path = String(pathname || '/');
  const hash = path.indexOf('#');
  if (hash >= 0) path = path.slice(0, hash);
  const query = path.indexOf('?');
  if (query >= 0) path = path.slice(0, query);
  if (!path.startsWith('/')) path = '/' + path;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  if (path.endsWith('/index.html')) path = path.slice(0, -'/index.html'.length) || '/';
  return path || '/';
}

export function splitPath(pathname) {
  const path = cleanPath(pathname);
  const segs = path.split('/').filter(Boolean);
  if (segs[segs.length - 1] === 'index.html') segs.pop();
  const idx = segs.findIndex((seg) => ROUTE_ROOTS.includes(seg));
  if (idx < 0) {
    return { base: segs.length ? '/' + segs.join('/') : '', rest: '/' };
  }
  const base = idx === 0 ? '' : '/' + segs.slice(0, idx).join('/');
  const rest = '/' + segs.slice(idx).join('/');
  return { base, rest };
}

export function parseRest(rest) {
  const parts = String(rest || '/').split('/').filter(Boolean);
  const head = parts[0] || '';
  if (!head) return { name: 'home', params: {} };
  if (!ROUTE_ROOTS.includes(head)) return { name: 'unknown', params: {} };
  if (head === 'lab') return { name: 'lab', params: { projectId: parts[1] || '' } };
  if (head === 'learn') return { name: 'learn', params: { slug: parts[1] || '' } };
  if (head === 'missions') return { name: 'missions', params: { id: parts[1] || '' } };
  if (head === 'parts') return { name: 'parts', params: { type: parts[1] || '' } };
  if (head === 'p') {
    if (!parts[1]) return { name: 'unknown', params: {} };
    return { name: 'share', params: { id: parts[1] } };
  }
  return { name: head, params: {} };
}

export function joinPath(base, rest) {
  const tail = rest.startsWith('/') ? rest : '/' + rest;
  if (!base) return tail || '/';
  if (tail === '/') return base;
  return base.replace(/\/$/, '') + tail;
}

export function hashToRest(hash) {
  const raw = String(hash || '').replace(/^#/, '').replace(/^\//, '').trim();
  if (!raw) return null;
  const head = raw.split('/')[0];
  if (!ROUTE_ROOTS.includes(head)) return null;
  return '/' + raw;
}

/** Drop a clean-path segment the lab inserts before api/run. The socket payload is unchanged. */
export function rewriteRunUrl(url) {
  return String(url).replace(
    /\/(?:lab|learn|missions|projects|parts|compare|settings|p)\/api\/run\//,
    '/api/run/',
  );
}
