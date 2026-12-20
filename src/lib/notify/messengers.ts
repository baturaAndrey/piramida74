import { isVkEnabled, sendVk } from "./vk";
import type { MessengerChannelId } from "./channels";
import type { NotifyResult } from "./email";

/**
 * Мессенджер для уведомлений о заявках. Все мессенджеры получают один и тот же простой текст
 * (`leadMessengerText`). `send` никогда не бросает; выключенный канал возвращает
 * `{ ok: false, error: "not_configured" }` — в админке это «пропущено», а не «ошибка».
 */
export interface MessengerChannel {
  id: MessengerChannelId;
  isEnabled(): boolean;
  send(text: string): Promise<NotifyResult>;
}

/** Record, а не массив: typecheck требует реализацию для каждого id из MESSENGER_CHANNEL_IDS */
const CHANNELS: Record<MessengerChannelId, MessengerChannel> = {
  vk: { id: "vk", isEnabled: isVkEnabled, send: sendVk },
};

export const MESSENGER_CHANNELS: readonly MessengerChannel[] = Object.values(CHANNELS);
