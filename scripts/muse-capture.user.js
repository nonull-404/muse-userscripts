// ==UserScript==
// @name         Muse Capture v2 (proxy-safe)
// @namespace    local.hermes.muse
// @version      2.0.1
// @updateURL    https://raw.githubusercontent.com/nonull-404/muse-userscripts/main/scripts/muse-capture.user.js
// @downloadURL  https://raw.githubusercontent.com/nonull-404/muse-userscripts/main/scripts/muse-capture.user.js
// @supportURL   https://github.com/nonull-404/muse-userscripts/issues
// @description  抓取 Muse 流式原文；用 Proxy 包构造器，不破坏页面
// @match        https://muse.ai/*
// @match        https://*.muse.ai/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function (){
  'use strict';
  if (window.__museCapV2) return;
  window.__museCapV2 = true;

  var KEY = 'museCaptureV2';
  var MAX = 1200;
  var store = [];
  try { store = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { store = []; }

  function push(kind, text, url){
    if (!text) return;
    store.push({ t: Date.now(), kind: kind, url: url || '', text: text });
    if (store.length > MAX) store.shift();
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  }

  function b64(u8) {
    var s = '', i, c;
    for (i = 0; i < u8.length; i += 8192) {
      c = u8.subarray(i, i + 8192);
      s += String.fromCharCode.apply(null, c);
    }
    return btoa(s);
  }

  function decodeBytes(u8) {
    try{
      var t = new TextDecoder('utf-8', { fatal: true }).decode(u8);
      if (t && t.replace(/[\s\x00-\x1f]/g, '').length > 2) return t;
    } catch (e) {}
    return 'b64:' + b64(u8);
  }

  // fetch：只观察，不改变返回值； Proxy 包装保持原函数属性
  var of = window.fetch;
  window.fetch = new Proxy(of, {
    apply: function (target, thisArg, args){
      var p = Reflect.apply(target, thisArg, args);
      try {
        var url = (args[0] && args[0].url) ? args[0].url : String(args[0]);
        p.then(function (res) {
          try {
            if (!/muse|thread|chat|complet|stream|noise/i.test(url)) return;
            var ct = res.headers.get('content-type') || '';
            var clone = res.clone();
            if (/event-stream|stream/i.test(ct) && clone.body && clone.body.getReader){
              var rd = clone.body.getReader();
              var dec = new TextDecoder();
              (function loop() {
                rd.read().then(function (r){
                  if (r.done){ push('sse-end', '', url); return; }
                  push('sse', dec.decode(r.value, { stream: true }), url);
                  loop();
                }).catch(function () {});
              })();
            } else{
              clone.text().then(function (t) { push('json', t, url); }).catch(function () {});
            }
          } catch (e) {}
        }).catch(function () {});
      } catch (e) {}
      return p;
    }
  });

  // WebSocket：Proxy 构造器，保留 OPEN/CLOSED 等静态属性与原型
  var OW = window.WebSocket;
  window.WebSocket = new Proxy(OW, {
    construct: function (target, args){
      var ws = Reflect.construct(target, args);
      try {
        ws.addEventListener('message', function (ev) {
          try {
            var d = ev.data;
            if (typeof d === 'string'){ push('ws', d, args[0]); return; }
            if (d instanceof ArrayBuffer){ push('ws', decodeBytes(new Uint8Array(d)), args[0]); return; }
            if (d && d.arrayBuffer) {
              d.arrayBuffer().then(function (b) { push('ws', decodeBytes(new Uint8Array(b)), args[0]); });
            }
          } catch (e) {}
        });
      } catch (e) {}
      return ws;
    }
  });

  // XHR：同样用 Proxy，不动原型
  var OX = window.XMLHttpRequest;
  window.XMLHttpRequest = new Proxy(OX, {
    construct: function (target, args) {
      var x = Reflect.construct(target, args);
      var last = 0;
      try {
        x.addEventListener('progress', function (){
          try {
            var t = x.responseText;
            if (typeof t === 'string' && t.length > last){
              push('xhr', t.slice(last), x.responseURL);
              last = t.length;
            }
          } catch (e) {}
        });
      } catch (e) {}
      return x;
    }
  });

  // DOM 快照：120ms 一次，替换前会留下多份
  var lastDom = '';
  function snap() {
    try{
      var el = document.querySelector('main') || document.body;
      if (!el) return;
      var t = (el.innerText || '').trim();
      if (t && t !== lastDom) { lastDom = t; push('dom', t, location.href); }
    } catch (e) {}
  }

  function download() {
    var blob = new Blob([JSON.stringify(store, null, 1)],{ type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'muse-capture-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
  }

  function mount() {
    if (document.getElementById('__museCapBtn')) return;
    var b = document.createElement('button');
    b.id = '__museCapBtn';
    b.textContent = '导出抓取(' + store.length + ')';
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:8px 12px;' +
      'background:#111;color:#fff;border:1px solid #444;border-radius:8px;font:12px/1.4 sans-serif;cursor:pointer;opacity:.85';
    b.onclick = download;
    document.body.appendChild(b);
    setInterval(snap, 120);
    setInterval(function (){
      var el = document.getElementById('__museCapBtn');
      if (el) el.textContent = '导出抓取(' + store.length + ')';
    }, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else{ mount(); }

  console.log('[Muse Capture v2] installed, records:', store.length);
})();
