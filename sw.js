// Service Worker - Ma Collection Rugby
// Plus besoin d'incrémenter un numéro de version à chaque mise en ligne :
// les fichiers de l'appli (page, css, js) sont toujours pris sur le réseau en premier,
// le cache ne sert qu'hors connexion. Les images restent en cache (rapide).
const CACHE = 'rugby-app';
const IMG_CACHE = 'rugby-img-v1';
const ASSETS = ['./', './index.html', './css/app.css', './js/app.js', './manifest.json'];

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(ASSETS.map(function(u){ return new Request(u, {cache:'reload'}); })); }));
  self.skipWaiting();
});

self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k !== CACHE && k !== IMG_CACHE; }).map(function(k){ return caches.delete(k); }));
  }));
  self.clients.claim();
});

self.addEventListener('fetch', function(e){
  var url = e.request.url;
  if(e.request.method !== 'GET') return;
  // Données Supabase : réseau d'abord
  if(url.indexOf('supabase.co') >= 0 && url.indexOf('/storage/') < 0){
    e.respondWith(fetch(e.request).catch(function(){ return caches.match(e.request); }));
    return;
  }
  // Fichiers de l'appli (même site) : réseau d'abord, copie en cache pour le hors-ligne
  if(url.indexOf(self.registration.scope) === 0){
    e.respondWith(
      fetch(e.request, {cache:'no-cache'}).then(function(resp){
        if(resp.ok){ var cl = resp.clone(); caches.open(CACHE).then(function(c){ c.put(e.request, cl); }); }
        return resp;
      }).catch(function(){ return caches.match(e.request).then(function(r){ return r || caches.match('./index.html'); }); })
    );
    return;
  }
  // Images du stockage et librairies externes : cache d'abord
  e.respondWith(
    caches.match(e.request).then(function(cached){
      return cached || fetch(e.request).then(function(resp){
        if(url.indexOf('/storage/') >= 0 && resp.ok && /^image\//.test(resp.headers.get('content-type')||'')){ var clone = resp.clone(); caches.open(IMG_CACHE).then(function(c){ c.put(e.request, clone); }); }
        return resp;
      });
    })
  );
});
