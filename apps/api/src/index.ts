import { app } from './http/app';
import { asDb, type Env } from './env';
import { generateNotifications, pushToOrg } from './scheduler';

export { OrgWriter } from './do/OrgWriter';

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    const db = asDb(env.DB);
    ctx.waitUntil(generateNotifications(db).then((n) => pushToOrg(db, n)));
  },
} satisfies ExportedHandler<Env>;
