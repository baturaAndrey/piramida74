/**
 * Каналы уведомлений о заявках: идентификаторы и подписи.
 * Модуль без импортов — безопасен для клиентских компонентов и для схемы БД
 * (ключи `leads.notifyStatus` = идентификаторы каналов).
 *
 * Новый мессенджер (например, MAX): добавить id в MESSENGER_CHANNEL_IDS и подпись в
 * NOTIFY_CHANNEL_LABELS, реализацию — в `messengers.ts` (typecheck подскажет, где ещё).
 */

export const MESSENGER_CHANNEL_IDS = ["vk"] as const;
export type MessengerChannelId = (typeof MESSENGER_CHANNEL_IDS)[number];

export type NotifyChannelId = "email" | MessengerChannelId;

/** Порядок отображения в админке и CSV */
export const NOTIFY_CHANNEL_IDS: readonly NotifyChannelId[] = ["email", ...MESSENGER_CHANNEL_IDS];

export const NOTIFY_CHANNEL_LABELS: Record<NotifyChannelId, string> = {
  email: "Email",
  vk: "ВКонтакте",
};
