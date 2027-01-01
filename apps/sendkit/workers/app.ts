import { createRequestHandler } from "react-router";
import { runDelivery } from "../src/delivery";

const handle = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

export default {
  fetch: (request, env, ctx) => handle(request, { env, ctx }),
  scheduled: (_event, env) => runDelivery(env, Date.now()),
} satisfies ExportedHandler<Env>;
