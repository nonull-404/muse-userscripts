// ==UserScript==
// @name         Muse Capture v2 (proxy-safe)
// @namespace    local.hermes.muse
// @version      2.2.0
// @updateURL    https://raw.githubusercontent.com/nonull-404/muse-userscripts/main/scripts/muse-capture.user.js
// @downloadURL  https://raw.githubusercontent.com/nonull-404/muse-userscripts/main/scripts/muse-capture.user.js
// @supportURL   https://github.com/nonull-404/muse-userscripts/issues
// @description  抓取 Muse 流式原文 + 每会话只留最优/末次全文与增长轨迹（导出体积降 90%+）
// @match        https://muse.ai/*
// @match        https://*.muse.ai/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function (){
  'use strict';
  if (window.__museCapV2) return;
  window.__museCapV2 = true;

  var CAP_KEY = 'muse' + '.capture.v3';
  var TH_KEY = 'muse' + '.threads.v3';
  var CAP_MAX = 400, THREAD_MAX = 30, TRACE_MAX = 200;
  var store = load(CAP_KEY, []);
  var threads = load(TH_KEY, {});

  function load(k, d){ try { return JSON.parse(localStorage.getItem(k) || JSON.stringify(d)); } catch (e) { return d; } }
  function save(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function push(kind, text, url){
    if (!text) return;
    store.push({ t: Date.now(), kind: kind, url: url || '', text: text.slice(0, 2000) });
    if (store.length > CAP_MAX) store.shift();
    save(CAP_KEY, store);
  }
  function b64(u8){
    var s = '', i, c;
    for (i = 0; i < u8.length; i += 8192){ c = u8.subarray(i, i + 8192); s += String.fromCharCode.apply(null, c); }
    return btoa(s);
  }
  function dec(u8){
    try{ var t = new TextDecoder('utf-8',{ fatal: true }).decode(u8);
      if (t && t.replace(/[\s\x00-\x1f]/g, '').length > 2) return t; } catch (e) {}
    return 'b64:' + b64(u8);
  }

  var of = window.fetch;
  window.fetch = new Proxy(of,{ apply: function (target, ctx, args){
    var p = Reflect.apply(target, ctx, args);
    try{
      var url = (args[0] && args[0].url) ? args[0].url : String(args[0]);
      p.then(function (res){
        if (!/muse|thread|chat|complet|stream|noise/i.test(url)) return;
        var ct = res.headers.get('content-type') || '';
        var cl = res.clone();
        if (/event-stream|stream/i.test(ct) && cl.body && cl.body.getReader){
          var rd = cl.body.getReader(), d2 = new TextDecoder();
          (function loop(){ rd.read().then(function (r){
            if (r.done){ push('sse-end', '', url); return; }
            push('sse', d2.decode(r.value, { stream: true }), url); loop();
          }).catch(function (e){}); })();
        } else{ cl.text().then(function (t){ push('json', t, url); }).catch(function (e){}); }
      }).catch(function (e){});
    } catch (e) {}
    return p;
  }});

  var OW = window.WebSocket;
  window.WebSocket = new Proxy(OW,{ construct: function (target, args){
    var ws = Reflect.construct(target, args);
    try{
      ws.addEventListener('message', function (ev){
        var d = ev.data;
        if (typeof d === 'string'){ push('ws', d, args[0]); return; }
        if (d instanceof ArrayBuffer){ push('ws', dec(new Uint8Array(d)), args[0]); return; }
        if (d && d.arrayBuffer){ d.arrayBuffer().then(function (b){ push('ws', dec(new Uint8Array(b)), args[0]); }); }
      });
    } catch (e) {}
    return ws;
  }});

  var OX = window.XMLHttpRequest;
  window.XMLHttpRequest = new Proxy(OX, { construct: function (target, args){
    var x = Reflect.construct(target, args), last = 0;
    try{ x.addEventListener('progress', function (){
      var t = x.responseText;
      if (typeof t === 'string' && t.length > last){ push('xhr', t.slice(last), x.responseURL); last = t.length; }
    }); } catch (e) {}
    return x;
  }});

  // ---- 每会话只留：最优全文、末次全文、长度轨迹 ----
  var lastText = '';
  function threadId(){ var m = location.pathname.match(/thread\/([0-9a-f-]{36})/i); return m ? m[1] : 'new'; }
  function snap(){
    try {
      var el = document.querySelector('main') || document.body;
      if (!el) return;
      var t = (el.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
      if (!t || t === lastText) return;
      lastText = t;

      var id = threadId(), now = Date.now();
      var r = threads[id] || (threads[id] = { id: id, title: document.title || '', first: now, trace: [], best: null, final: null });
      r.last = now;
      r.title = document.title || r.title;

      if (!r.best || t.length > r.best.len) r.best ={ t: now, len: t.length, text: t };
      r.final = { t: now, len: t.length, text: t };

      var tr = r.trace;
      var prevLen = tr.length ? tr[tr.length - 1].len : 0;
      if (tr.length === 0 || Math.abs(t.length - prevLen) >= 200 || now - tr[tr.length - 1].t > 5000){
        tr.push({ t: now, len: t.length });
        if (tr.length > TRACE_MAX) tr.shift();
      }
      save(TH_KEY, threads);

      var ids = Object.keys(threads);
      if (ids.length > THREAD_MAX){
        ids.sort(function (a, b){ return (threads[a].last || 0) - (threads[b].last || 0); });
        delete threads[ids[0]]; save(TH_KEY, threads);
      }
    } catch (e) {}
  }

  function dl(name, obj){
    var blob = new Blob([JSON.stringify(obj, null, 1)],{ type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function stamp(){ return new Date().toISOString().replace(/[:.]/g, '-'); }

  function exportAll(){
    var out = { version: '2.2.0', exported_at: new Date().toISOString(), threads: [] };
    Object.keys(threads).forEach(function (id){
      var r = threads[id];
      var tr = r.trace || [];
      var dropped = false;
      for (var i = 1; i < tr.length; i++){ if (tr[i].len < tr[i - 1].len - 50){ dropped = true; break; } }
      out.threads.push({
        id: id, title: r.title, url: 'https://muse.ai/thread/' + id,
        first_seen: r.first, last_seen: r.last,
        best_len: r.best ? r.best.len : 0,
        best_text: r.best ? r.best.text : '',
        final_len: r.final ? r.final.len : 0,
        final_text: r.final ? r.final.text : '',
        replaced_hint: dropped,
        trace: tr
      });
    });
    dl('muse-threads-' + stamp() + '.json', out);
  }

  function mount(){
    if (document.getElementById('__museCapBtns')) return;
    var box = document.createElement('div');
    box.id = '__museCapBtns';
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px;font:12px/1.4 sans-serif';
    function mk(label, fn, bg){
      var b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'padding:8px 12px;background:' + bg + ';color:#fff;border:1px solid #444;border-radius:8px;cursor:pointer;opacity:.9';
      b.onclick = fn; box.appendChild(b); return b;
    }
    var bStats = mk('会话: 0', function (){}, '#333');
    mk('导出会话', exportAll, '#111');
    mk('清空', function (){
      if (!confirm('清空本地记录？')) return;
      store = []; threads = {}; save(CAP_KEY, store); save(TH_KEY, threads);
      bStats.textContent = '会话: 0';
    }, '#6b1d1d');
    document.body.appendChild(box);
    setInterval(snap, 150);
    setInterval(function (){
      bStats.textContent = '会话: ' + Object.keys(threads).length + ' / 抓包: ' + store.length;
    }, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  console.log('[Muse Capture v2.2] installed; threads:', Object.keys(threads).length);
})();
