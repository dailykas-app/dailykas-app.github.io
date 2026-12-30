const V='dailykas-v10',CORE=['./','index.html','config.js','account.js','privacy.html','manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png','logo-struk.webp'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('dailykas-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
/* internet dulu, simpanan dipakai saat offline; data akun tidak pernah disimpan di sini */
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})
    .catch(()=>caches.match(r,{ignoreSearch:true,ignoreVary:true}).then(m=>m||caches.match('index.html'))));
});
