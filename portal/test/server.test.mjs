import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createPortalServer } from '../server.mjs';

const credentials = { PORTAL_PREVIEW_ENABLED: 'true', PORTAL_PREVIEW_USER: 'reviewer', PORTAL_PREVIEW_PASSWORD: 'test-only-password-with-32-characters' };
const authorization = `Basic ${Buffer.from(`${credentials.PORTAL_PREVIEW_USER}:${credentials.PORTAL_PREVIEW_PASSWORD}`).toString('base64')}`;
async function start(t, env) {
  const server = await createPortalServer(env);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => { server.close(done); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
test('closed by default; health is available without exposing the prototype', async (t) => {
  const base = await start(t, {});
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  for (const path of ['/', '/01_NCTS_BRANDED_v15.html', '/ascend_logo_correct.png']) {
    assert.equal((await fetch(base + path, { headers: { authorization } })).status, 503);
  }
});
test('invalid preview credentials stop startup', async () => {
  for (const env of [{ PORTAL_PREVIEW_ENABLED: 'true', PORTAL_PREVIEW_REQUIRE_AUTH: 'true' }, { ...credentials, PORTAL_PREVIEW_PASSWORD: 'short' }, { ...credentials, PORTAL_PREVIEW_USER: 'a:b' }]) {
    await assert.rejects(createPortalServer(env), /Preview requires/);
  }
});
test('without any gate variable the portal starts and serves without Basic auth', async (t) => {
  for (const env of [{ PORTAL_PREVIEW_ENABLED: 'true' }, { PORTAL_ENABLED: 'true' }]) {
    const base = await start(t, env);
    const response = await fetch(base + '/');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('www-authenticate'), null);
  }
});
test('PORTAL_ENABLED wins over the legacy name', async (t) => {
  const base = await start(t, { PORTAL_ENABLED: 'false', PORTAL_PREVIEW_ENABLED: 'true' });
  assert.equal((await fetch(base + '/')).status, 503);
});
test('quote intake rate limit counts each visitor separately behind Railway', async (t) => {
  const base = await start(t, { PORTAL_ENABLED: 'true', PORTAL_PUBLIC_QUOTES: 'true', RAILWAY_ENVIRONMENT_ID: 'test' });
  const post = (ip) => fetch(base + '/api/quote-request', { method: 'POST', headers: { 'X-Real-IP': ip, 'Content-Type': 'application/json' }, body: '{' });
  for (let i = 0; i < 10; i++) assert.equal((await post('203.0.113.1')).status, 400);
  assert.equal((await post('203.0.113.1')).status, 429);
  assert.equal((await post('203.0.113.2')).status, 400);
});
test('without a trusted proxy the forwarded header is ignored', async (t) => {
  const base = await start(t, { PORTAL_ENABLED: 'true', PORTAL_PUBLIC_QUOTES: 'true' });
  const post = (ip) => fetch(base + '/api/quote-request', { method: 'POST', headers: { 'X-Real-IP': ip, 'Content-Type': 'application/json' }, body: '{' });
  for (let i = 0; i < 10; i++) assert.equal((await post('198.51.100.' + i)).status, 400);
  assert.equal((await post('198.51.100.99')).status, 429);
});
test('every prototype asset requires server authentication, including direct module URLs', async (t) => {
  const base = await start(t, credentials);
  for (const path of ['/', '/index.html', '/01_NCTS_BRANDED_v15.html', '/02_LOJISTIK_PORTAL_BRANDED_v14.html', '/03_KULLANICI_YONETIMI.html', '/ascend_logo_correct.png']) {
    const denied = await fetch(base + path);
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate'), /Basic/);
    assert.equal((await fetch(base + path, { headers: { authorization: 'Basic wrong' } })).status, 401);
    const allowed = await fetch(base + path, { headers: { authorization } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('cache-control'), 'no-store');
    assert.match(allowed.headers.get('x-robots-tag'), /noindex/);
    assert.ok((await allowed.arrayBuffer()).byteLength > 0);
  }
});
test('only allowlisted files are served; unknown write/API endpoints are rejected', async (t) => {
  const base = await start(t, credentials);
  for (const path of ['/.env', '/server.mjs', '/package.json', '/prototype/index.html', '/%2e%2e%2f.env', '/api/ncts/finance', '/api/export']) {
    assert.equal((await fetch(base + path, { headers: { authorization } })).status, 404);
  }
  assert.equal((await fetch(base, { method: 'POST', headers: { authorization } })).status, 405);
  const head = await fetch(base, { method: 'HEAD', headers: { authorization } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

 test('HTTPS origin accepts proxy requests and issues Secure session cookies',async t=>{const base=await start(t,{...credentials,PORTAL_PUBLIC_ORIGIN:'https://portal.example.com'});const response=await fetch(base+'/api/tenant/login',{method:'POST',headers:{authorization,Origin:'https://portal.example.com','Content-Type':'application/json'},body:JSON.stringify({username:'yonetici.demo',password:'AscendDemo!2026'})});assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/; Secure/);assert.match(response.headers.get('strict-transport-security'),/max-age/);const denied=await fetch(base+'/api/tenant/login',{method:'POST',headers:{authorization,Origin:'https://evil.example','Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);});
 test('non-HTTPS public origin fails closed',async()=>{await assert.rejects(createPortalServer({...credentials,PORTAL_PUBLIC_ORIGIN:'http://portal.example.com'}),/HTTPS origin/);});
