import { randomInt } from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { truncateText } from "./text";
import type { NotifyResult } from "./email";

/**
 * Отправка уведомлений в беседу ВКонтакте от имени сообщества (метод messages.send).
 * Документация: https://dev.vk.com/method/messages.send
 */

export const VK_API_URL = "https://api.vk.com/method/messages.send";
export const VK_API_VERSION = "5.199";
/** Лимит длины текста сообщения VK */
export const VK_MAX_LENGTH = 4096;
const VK_TIMEOUT_MS = 10_000;
/** random_id — int32; берём положительный диапазон */
const VK_RANDOM_ID_MAX = 2 ** 31 - 1;
const VK_ERROR_MSG_MAX = 200;
/** peer_id: id пользователя, 2000000000 + chat_id для беседы или -id сообщества */
const PEER_ID_PATTERN = /^-?\d{1,19}$/;

let notConfiguredWarned = false;

type VkConfig = { token: string; peerId: string };

type VkResponse = {
  response?: unknown;
  error?: { error_code?: unknown; error_msg?: unknown };
};

/** Настройки из env или null, если канал выключен (нет токена или peer_id). Не бросает. */
function readConfig(): VkConfig | null {
  try {
    const env = getServerEnv();
    if (!env.VK_GROUP_TOKEN || !env.VK_PEER_ID) return null;
    return { token: env.VK_GROUP_TOKEN, peerId: env.VK_PEER_ID.trim() };
  } catch {
    return null;
  }
}

export function isVkEnabled(): boolean {
  return readConfig() !== null;
}

function describeVkError(error: NonNullable<VkResponse["error"]>): string {
  const code = typeof error.error_code === "number" ? error.error_code : "?";
  const message =
    typeof error.error_msg === "string" ? error.error_msg.slice(0, VK_ERROR_MSG_MAX) : "unknown";
  return `vk error ${code}: ${message}`;
}

/**
 * Отправляет текстовое сообщение в беседу. Никогда не бросает.
 * Токен передаётся в теле POST (не в URL) и не попадает ни в логи, ни в результат.
 */
export async function sendVk(text: string): Promise<NotifyResult> {
  const config = readConfig();
  if (!config) {
    // Канал необязательный: предупреждаем один раз за процесс, а не на каждую заявку
    if (!notConfiguredWarned) {
      notConfiguredWarned = true;
      console.warn("[notify/vk] VK_GROUP_TOKEN / VK_PEER_ID не заданы — уведомления пропускаются");
    }
    return { ok: false, error: "not_configured" };
  }
  if (!PEER_ID_PATTERN.test(config.peerId)) {
    console.error("[notify/vk] VK_PEER_ID должен быть целым числом (2000000000 + id беседы)");
    return { ok: false, error: "invalid_peer_id" };
  }

  const body = new URLSearchParams({
    access_token: config.token,
    peer_id: config.peerId,
    // Новый random_id на каждую отправку: повторная отправка из админки не должна схлопываться
    random_id: String(randomInt(1, VK_RANDOM_ID_MAX)),
    message: truncateText(text, VK_MAX_LENGTH),
    // Без превью ссылки на админку и без уведомлений по @-упоминаниям из текста клиента
    dont_parse_links: "1",
    disable_mentions: "1",
    v: VK_API_VERSION,
  });

  try {
    const res = await fetch(VK_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(VK_TIMEOUT_MS),
    });
    if (!res.ok) {
      const error = `vk http ${res.status}`;
      console.error("[notify/vk]", error);
      return { ok: false, error };
    }
    const json = (await res.json().catch(() => null)) as VkResponse | null;
    // VK сообщает об ошибках с HTTP 200 и полем error; request_params из ответа не логируем
    if (json?.error) {
      const error = describeVkError(json.error);
      console.error("[notify/vk]", error);
      return { ok: false, error };
    }
    if (!json || json.response === undefined) {
      console.error("[notify/vk] unexpected response");
      return { ok: false, error: "vk unexpected response" };
    }
    return { ok: true };
  } catch (err) {
    // Текст исходной ошибки fetch не логируем: он может содержать детали запроса
    const timeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const error = timeout ? "timeout" : "network_error";
    console.error("[notify/vk] request failed:", error);
    return { ok: false, error };
  }
}
