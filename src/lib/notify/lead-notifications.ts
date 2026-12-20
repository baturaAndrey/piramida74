import type { LeadNotifyStatus } from "@/lib/schema";
import { channelStatus } from "./channel-status";
import { type NotifyResult, sendEmail } from "./email";
import { type LeadForNotify, leadEmail, leadMessengerText } from "./lead-templates";
import { type MessengerChannel, MESSENGER_CHANNELS } from "./messengers";

const NOT_CONFIGURED: NotifyResult = { ok: false, error: "not_configured" };

/** Запускает отправку и превращает и результат, и исключение (в т.ч. синхронное) в settled-результат. */
async function settle(
  send: () => Promise<NotifyResult>
): Promise<PromiseSettledResult<NotifyResult>> {
  try {
    return { status: "fulfilled", value: await send() };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

/**
 * Выключенный мессенджер пропускается без запроса и без построения текста: о ненастроенных
 * каналах один раз предупреждает `checkEnv()` при старте сервера.
 */
function sendToMessenger(
  channel: MessengerChannel,
  buildText: () => string
): Promise<PromiseSettledResult<NotifyResult>> {
  return settle(async () => (channel.isEnabled() ? channel.send(buildText()) : NOT_CONFIGURED));
}

/**
 * Рассылает уведомление о заявке по всем каналам (email + мессенджеры) параллельно и
 * возвращает статус для `leads.notifyStatus`. Каналы изолированы: сбой одного (включая
 * ошибку шаблона) не мешает остальным. Никогда не бросает.
 */
export async function sendLeadNotifications(
  lead: LeadForNotify,
  opts: { includePii: boolean }
): Promise<LeadNotifyStatus> {
  const buildText = () => leadMessengerText(lead, opts);
  const [email, messengers] = await Promise.all([
    settle(async () => sendEmail(leadEmail(lead))),
    Promise.all(
      MESSENGER_CHANNELS.map(async (channel) => ({
        id: channel.id,
        result: await sendToMessenger(channel, buildText),
      }))
    ),
  ]);

  const status: LeadNotifyStatus = { email: channelStatus(email) };
  for (const { id, result } of messengers) status[id] = channelStatus(result);
  return status;
}
