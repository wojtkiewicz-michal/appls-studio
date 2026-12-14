// boards-pub: the only public part of the board, for Instagram to fetch a post's pictures and videos.
// A separate Worker without Cloudflare Access, bound to the same R2 bucket and D1 database as "boards".
// It serves nothing but the temporary files the board Worker creates for a post:
//   /pub/<32 hex>.jpg  a picture made for the post (deleted after publishing)
//   /pub/<32 hex>.mp4  a one-time link to a Gallery video (removed after publishing, or after 2 days)
// Bindings (Settings › Bindings): R2 bucket "boards-images" as BUCKET, D1 database "boards" as DB.
// Studio checks this Worker is public by asking for a file that does not exist: it must answer 404 here, not a login page.
const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'x-boards-pub': '1', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-boards-pub' } });

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    let key = null, type = 'image/jpeg';
    if (/^\/pub\/[a-f0-9]{32}\.jpg$/.test(p)) key = p.slice(1);
    else if (/^\/pub\/[a-f0-9]{32}\.mp4$/.test(p)) {
      const row = await env.DB.prepare('SELECT asset, created FROM pub_links WHERE token = ?1').bind(p.slice(5, 37)).first();
      if (!row || row.created < Date.now() - 2 * 86400000) return NOT_FOUND();
      key = row.asset; type = 'video/mp4';
    } else return NOT_FOUND();
    const range = req.headers.get('range');
    const obj = await env.BUCKET.get(key, range ? { range: req.headers } : {});
    if (!obj) return NOT_FOUND();
    const h = { 'content-type': obj.httpMetadata?.contentType || type, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'access-control-allow-origin': '*' };
    if (range && obj.range) {
      const st = obj.range.offset ?? 0, len = obj.range.length ?? (obj.size - st);
      return new Response(req.method === 'HEAD' ? null : obj.body, { status: 206, headers: { ...h, 'content-range': `bytes ${st}-${st + len - 1}/${obj.size}`, 'content-length': String(len) } });
    }
    return new Response(req.method === 'HEAD' ? null : obj.body, { headers: { ...h, 'content-length': String(obj.size) } });
  },
};
