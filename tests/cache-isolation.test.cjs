const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
const scope = 'https://yarnbucket.github.io/DEATH_MATCH/';
const current = 'death-trails-v4-pwa-010-cache-isolation1';
const old = 'death-trails-v4-pwa-010-recovery';
const others = ['wto-shell-v138','tai2me-v1-18-0','wtg-shell-0.1H9g','unrelated-app','death-trailsevil'];
function harness() {
  const handlers = new Map();
  const stores = new Map([current,old,...others].map(key => [key,new Map()]));
  const deleted = [], calls = [], writes = [];
  let network = async request => new Response('fresh network');
  const href = request => new URL(typeof request === 'string' ? request : request.url,scope).href;
  const ownCache = key => {
    if (!stores.has(key)) stores.set(key,new Map());
    const store = stores.get(key);
    return {
      addAll: async urls => { for (const url of urls) store.set(href(url),new Response('installed')); },
      match: async (request,options) => {
        const url = href(request);
        if (!options?.ignoreSearch) return store.get(url)?.clone();
        const comparable = u => { const n = new URL(u); n.search=''; return n.href; };
        for (const [k,v] of store) if (comparable(k) === comparable(url)) return v.clone();
      },
      put: async (request,response) => { writes.push([key,href(request)]);store.set(href(request),response.clone()); }
    };
  };
  vm.runInNewContext(source,{
    URL,Response,Promise,
    self:{registration:{scope},location:new URL(scope),clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(name,fn)=>handlers.set(name,fn)},
    caches:{keys:async()=>[...stores.keys()],delete:async key=>{deleted.push(key);return stores.delete(key);},open:async key=>ownCache(key),match:async()=>{throw Error('Origin-wide cache lookup forbidden');}},
    fetch:request=>{calls.push(href(request));return network(request);}
  });
  async function dispatch(name,request) {
    const waits=[];let response;
    handlers.get(name)({request,waitUntil:p=>waits.push(Promise.resolve(p)),respondWith:p=>{response=Promise.resolve(p);}});
    const result = response ? await response : undefined;
    for(let i=0;i<waits.length;i++) await waits[i];
    return result;
  }
  return {dispatch,stores,deleted,calls,writes,setNetwork:fn=>{network=fn;},seed:(key,url,value)=>stores.get(key).set(href(url),new Response(value))};
}
const req=(url,mode='cors',method='GET')=>({url:new URL(url,scope).href,mode,method});
test('activation removes only outdated app-owned caches',async()=>{
  const h=harness();await h.dispatch('activate');
  assert.deepEqual(h.deleted,[old]);assert.ok(h.stores.has(current));
  for(const key of others)assert.ok(h.stores.has(key),key);
});
test('sibling applications, unapproved external API and POST bypass worker',async()=>{
  const h=harness();
  for(const r of [req('https://yarnbucket.github.io/WTO/index.html','navigate'),req('https://yarnbucket.github.io/DEATH_MATCH-other/file.js'),req('https://wheres-the-game.onrender.com/resolve?sport=nfl'),req('app.html','cors','POST')])assert.equal(await h.dispatch('fetch',r),undefined);
  assert.equal(h.calls.length,0);assert.equal(h.writes.length,0);
});
test('offline lookup cannot read another app cache even for the identical URL',async()=>{
  const h=harness();h.seed(others[0],'asset.js','wrong app');h.setNetwork(async()=>{throw Error('offline')});
  const result=await h.dispatch('fetch',req('asset.js'));assert.equal(result.type,'error');
  h.seed(current,'asset.js','own asset');assert.equal(await (await h.dispatch('fetch',req('asset.js'))).text(),'own asset');
});
test('offline navigation returns only own index',async()=>{
  const h=harness();h.seed(current,'index.html','own index');h.seed(others[0],'index.html','wrong index');h.setNetwork(async()=>{throw Error('offline')});
  assert.equal(await (await h.dispatch('fetch',req('missing.html','navigate'))).text(),'own index');
});
test('online navigation caches a successful response in current app cache only',async()=>{
  const h=harness();h.seed(current,'index.html','stale');const result=await h.dispatch('fetch',req('index.html','navigate'));
  assert.equal(await result.text(),'fresh network');assert.equal(h.writes.length,1);assert.equal(h.writes[0][0],current);
});
test('installation keeps existing application shell assets',async()=>{
  const h=harness();await h.dispatch('install');assert.ok(h.stores.get(current).has(new URL('index.html',scope).href));assert.ok(h.stores.get(current).has(new URL('manifest.webmanifest',scope).href));
});
test('Google Fonts are cached only in own cache; external navigation bypasses',async()=>{
  const h=harness();const font='https://fonts.gstatic.com/example.woff2';
  h.seed(others[0],font,'wrong font');assert.equal(await (await h.dispatch('fetch',req(font))).text(),'fresh network');
  assert.equal(h.writes[0][0],current);assert.equal(await h.dispatch('fetch',req(font,'navigate')),undefined);
});
