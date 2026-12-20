/**
 * Подсказка для настройки уведомлений VK: печатает peer_id и названия бесед сообщества,
 * чтобы найти значение VK_PEER_ID (`pnpm vk:peers`).
 *
 *   VK_GROUP_TOKEN=… pnpm vk:peers      # или токен в .env
 *
 * Только для разработки/настройки: в Docker-образ не собирается (см. scripts/build-scripts.mjs).
 * Токен передаётся в теле POST-запроса и не выводится.
 *
 * Документация: https://dev.vk.com/method/messages.getConversations
 */

const VK_API_URL = "https://api.vk.com/method/messages.getConversations";
const VK_API_VERSION = "5.199";
/** Максимум, который отдаёт метод за один запрос */
const PAGE_SIZE = 200;
const TIMEOUT_MS = 10_000;

type Conversation = {
  peer?: { id?: number; type?: string; local_id?: number };
  chat_settings?: { title?: string };
};

type GetConversationsResponse = {
  response?: { count?: number; items?: { conversation?: Conversation }[] };
  error?: { error_code?: number; error_msg?: string };
};

class VkPeersError extends Error {}

/** Не process.exit(): на Windows он падает, пока у fetch открыты keep-alive сокеты */
function fail(message: string): never {
  throw new VkPeersError(message);
}

async function fetchConversations(token: string): Promise<Conversation[]> {
  const body = new URLSearchParams({
    access_token: token,
    count: String(PAGE_SIZE),
    filter: "all",
    v: VK_API_VERSION,
  });
  let res: Response;
  try {
    res = await fetch(VK_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    fail(
      name === "TimeoutError" ? "VK API не ответил за 10 с" : "сетевая ошибка при запросе к VK API"
    );
  }
  if (!res.ok) fail(`VK API вернул HTTP ${res.status}`);

  const json = (await res.json().catch(() => null)) as GetConversationsResponse | null;
  if (json?.error) {
    fail(`ошибка VK ${json.error.error_code ?? "?"}: ${json.error.error_msg ?? "unknown"}`);
  }
  if (!json?.response) fail("неожиданный ответ VK API");
  return (json.response.items ?? []).flatMap((item) =>
    item.conversation ? [item.conversation] : []
  );
}

async function main(): Promise<void> {
  const token = process.env.VK_GROUP_TOKEN?.trim();
  if (!token) fail("не задан VK_GROUP_TOKEN (в .env или в окружении)");

  const conversations = await fetchConversations(token);
  const chats = conversations.filter((c) => c.peer?.type === "chat");

  if (chats.length === 0) {
    console.log(
      [
        "Беседы не найдены. Проверьте, что:",
        "  1) сообщество добавлено в беседу (в настройках сообщества включена возможность",
        "     добавлять его в беседы);",
        "  2) после добавления в беседе есть хотя бы одно сообщение — например, упоминание",
        "     сообщества через @ — или сообществу выдан доступ ко всей переписке беседы;",
        "  3) токен выдан с правом «Сообщения сообщества».",
      ].join("\n")
    );
    return;
  }

  console.log("Беседы сообщества (VK_PEER_ID = peer_id):\n");
  for (const chat of chats) {
    const title = chat.chat_settings?.title ?? "(без названия)";
    console.log(`  peer_id ${chat.peer?.id ?? "?"}  —  ${title}`);
  }
  console.log("\nСкопируйте peer_id нужной беседы в переменную VK_PEER_ID.");
}

main().catch((err: unknown) => {
  const message = err instanceof VkPeersError ? err.message : "непредвиденная ошибка";
  console.error(`[vk-peers] ${message}`);
  if (!(err instanceof VkPeersError)) console.error(err);
  process.exitCode = 1;
});
