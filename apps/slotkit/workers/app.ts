import { createRequestHandler } from "react-router";
import { syncEveryone } from "../src/google-sync";

const handle = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

export default {
  fetch: (request, env, ctx) => handle(request, { env, ctx }),
  scheduled: (_event, env) => syncEveryone(env),
} satisfies ExportedHandler<Env>;
