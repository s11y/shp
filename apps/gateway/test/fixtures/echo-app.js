// Dummy app: echoes what it received. APP_NAME var distinguishes instances.
const erased = [];
export default {
  async fetch(request, env) {
    const { pathname, host } = new URL(request.url);
    // Keeps what it was asked to erase, for GET /__erased. Someone whose address starts with "stuck" cannot be erased.
    if (pathname === "/_shp/space" && request.method === "DELETE") {
      const token = request.headers.get("x-shp-identity");
      if (!token) return new Response("Unauthorized", { status: 401 });
      if (atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")).includes('"email":"stuck')) return new Response("no", { status: 500 });
      erased.push({ host, token });
      return new Response(null, { status: 204 });
    }
    if (pathname === "/__erased") return Response.json(erased);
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
