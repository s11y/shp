// Dummy app: echoes what it received. APP_NAME var distinguishes instances.
export default {
  async fetch(request, env) {
    const body = JSON.stringify({
      app: env.APP_NAME,
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers),
      body: request.body ? await request.text() : null,
    });
    const headers = new Headers({ "content-type": "application/json", "set-cookie": `fan=${env.APP_NAME}; Path=/; HttpOnly` });
    // ?evil=1: the app tries to set the gateway's session cookie.
    if (new URL(request.url).searchParams.has("evil")) {
      headers.append("set-cookie", "shp.session_token=forged; Path=/");
      headers.append("set-cookie", "__Secure-shp.session_token=forged; Path=/; Secure");
    }
    return new Response(body, { headers });
  },
};
