export default {
  fetch(request, env) {
    return new Response(`dummy ${new URL(request.url).pathname} keys=${env.SHP_IDENTITY_PUBLIC_KEYS}`);
  },
};
