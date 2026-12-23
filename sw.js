/* Offline use. The page comes from the network first, so that a new version shows at once.
   Without a network, after 4 seconds, or with an error of the server, it comes from the cache. The fonts and the icons come from the cache first.
   This file does not touch the training data. The data is in localStorage. */
'use strict';
var VERSION = 'nextgen27-1';
var FILES = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
var FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
var ROOT = new URL('./', self.location).href;

self.addEventListener('install', function(ev){
  ev.waitUntil(caches.open(VERSION).then(function(c){ return c.addAll(FILES); }).then(function(){ return self.skipWaiting(); }));
});
/* Other pages on this address can have their own caches. Remove only the old caches of this page. */
self.addEventListener('activate', function(ev){
  ev.waitUntil(caches.keys().then(function(L){
    return Promise.all(L.filter(function(k){ return k.indexOf('nextgen27-') === 0 && k !== VERSION; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});

function put(key, res){ var copy = res.clone(); return caches.open(VERSION).then(function(c){ return c.put(key, copy); }).catch(function(){}); }
function saved(key){ return caches.open(VERSION).then(function(c){ return c.match(key); }); }
function page(ev){
  var copy = null, net = fetch(ev.request).then(function(res){ if (res.ok) copy = put(ROOT, res); return res; });
  var slow = new Promise(function(ok){ setTimeout(ok, 4000); }).then(function(){ return saved(ROOT); });
  ev.waitUntil(net.then(function(){ return copy; }, function(){}));
  /* An error page (404, 503) comes only if there is no copy. */
  var good = net.then(function(res){ return res.ok ? res : saved(ROOT).then(function(hit){ return hit || res; }); }, function(){ return saved(ROOT); });
  return Promise.race([good, slow]).then(function(res){ return res || net; });
}
function cacheFirst(ev){
  return saved(ev.request).then(function(hit){
    return hit || fetch(ev.request).then(function(res){ if (res.ok) ev.waitUntil(put(ev.request, res)); return res; });
  });
}
self.addEventListener('fetch', function(ev){
  var q = ev.request, at = q.url.split(/[?#]/)[0];
  if (q.method !== 'GET') return;
  if (q.mode === 'navigate'){ if (at === ROOT || at === ROOT + 'index.html') ev.respondWith(page(ev)); return; }
  if (FONTS.test(q.url) || at.indexOf(ROOT + 'icons/') === 0 || at === ROOT + 'manifest.webmanifest') ev.respondWith(cacheFirst(ev));
});
