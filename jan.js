/* JANコード → 商品名（Yahoo!ショッピング 商品検索API v3）
 * Client ID は設定画面で入力し、この端末の localStorage（fm_yahoo_appid）にだけ保存する。コードには書かない。
 * 中継サーバー（yahoo-proxy/worker.js）を使う場合は PROXY にURLを入れる（入力は不要になる）。 */
(function () {
  'use strict';
  const KEY = 'fm_yahoo_appid';
  const appId = () => { try { return (localStorage.getItem(KEY) || '').trim(); } catch (e) { return ''; } };
  const PROXY = '';
  const API = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch';
  const cache = new Map();
  let lastAt = 0;

  function valid(code) {
    if (!/^(\d{8}|\d{13})$/.test(code)) return false;
    const d = code.split('').map(Number), check = d.pop();
    const total = d.reverse().reduce((s, n, i) => s + n * (i % 2 ? 1 : 3), 0);
    return (10 - total % 10) % 10 === check;
  }
  async function viaFetch(url) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); }
    finally { clearTimeout(t); }
  }
  // ブラウザの直接通信が拒否された場合の予備（callback対応の場合のみ成功）
  function viaScript(url) {
    return new Promise((resolve, reject) => {
      const name = 'fmJan' + Date.now(), s = document.createElement('script');
      const done = (fn, v) => { clearTimeout(t); delete window[name]; s.remove(); fn(v); };
      const t = setTimeout(() => done(reject, Error('timeout')), 8000);
      window[name] = data => done(resolve, data);
      s.onerror = s.onload = () => setTimeout(() => { if (window[name]) done(reject, Error('blocked')); }, 0);
      s.src = url + '&callback=' + name;
      document.head.appendChild(s);
    });
  }
  const clean = n => String(n || '').replace(/【[^】]*】|\[[^\]]*\]|★|☆/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

  async function lookup(code) {
    if (cache.has(code)) return cache.get(code);
    const wait = lastAt + 1100 - Date.now();   // 利用制限: 1秒1回
    lastAt = Date.now() + Math.max(0, wait);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    let data;
    if (PROXY) data = await viaFetch(PROXY + '?jan_code=' + code);
    else {
      const url = API + '?appid=' + encodeURIComponent(appId()) + '&jan_code=' + code + '&results=8';
      try { data = await viaFetch(url); } catch (e) { data = await viaScript(url); }
    }
    if (!data || !Array.isArray(data.hits)) throw Error('response');
    const names = [...new Set(data.hits.map(h => clean(h.name)).filter(Boolean))].slice(0, 3);
    cache.set(code, names);
    return names;
  }
  window.FMJan = { lookup, valid, KEY, ready: () => !!(PROXY || appId()) };
})();
