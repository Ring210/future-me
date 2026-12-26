// Cloudflare Workers 用の中継。環境変数 YAHOO_APP_ID（Secret）にClient IDを登録する。
const ORIGIN = 'https://ring210.github.io';
export default {
  async fetch(request, env) {
    const headers = { 'Access-Control-Allow-Origin': ORIGIN, 'Content-Type': 'application/json' };
    const code = new URL(request.url).searchParams.get('jan_code') || '';
    if (request.headers.get('Origin') !== ORIGIN || !/^(\d{8}|\d{13})$/.test(code))
      return new Response('{"error":"bad request"}', { status: 400, headers });
    const url = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch?results=8&jan_code=' + code + '&appid=' + encodeURIComponent(env.YAHOO_APP_ID);
    const r = await fetch(url);
    return new Response(r.body, { status: r.status, headers });
  },
};
