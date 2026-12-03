import { app } from './http/app';
import { asDb, type Env } from './env';
import { colomboToday } from './lib/time';
import { autoPostRecurringExpenses, generateNotifications, pushToOrg, sendSmsForNotes, WebhookSmsSender } from './scheduler';

export { OrgWriter } from './do/OrgWriter';

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    const db = asDb(env.DB);
    const today = colomboToday();
    ctx.waitUntil(
      (async () => {
        await autoPostRecurringExpenses(db, today, (orgId, actor, req) =>
          env.ORG_WRITER.get(env.ORG_WRITER.idFromName(orgId)).execute(actor, req),
        );
        const notes = await generateNotifications(db, today);
        await pushToOrg(db, notes);
        if (env.SMS_WEBHOOK_URL) {
          await sendSmsForNotes(db, notes, new WebhookSmsSender(env.SMS_WEBHOOK_URL, env.SMS_API_KEY));
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
