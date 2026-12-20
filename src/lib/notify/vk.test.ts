import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isVkEnabled, sendVk, VK_API_URL, VK_API_VERSION, VK_MAX_LENGTH } from "./vk";

const TOKEN = "vk1.a.secret-token";
const PEER_ID = "2000000001";

const env = vi.hoisted((): { VK_GROUP_TOKEN?: string; VK_PEER_ID?: string } => ({}));
vi.mock("@/lib/env", () => ({ getServerEnv: () => env }));

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Тело последнего запроса как URLSearchParams */
function lastRequest(): { url: string; init: RequestInit; params: URLSearchParams } {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("fetch не вызывался");
  const [url, init = {}] = call;
  return { url: String(url), init, params: new URLSearchParams(String(init.body)) };
}

beforeEach(() => {
  env.VK_GROUP_TOKEN = TOKEN;
  env.VK_PEER_ID = PEER_ID;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sendVk", () => {
  it("успех: POST form-urlencoded с токеном в теле, а не в URL", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ response: 123 }));

    await expect(sendVk("Новая заявка #1")).resolves.toEqual({ ok: true });

    const { url, init, params } = lastRequest();
    expect(url).toBe(VK_API_URL);
    expect(url).not.toContain(TOKEN);
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(params.get("access_token")).toBe(TOKEN);
    expect(params.get("peer_id")).toBe(PEER_ID);
    expect(params.get("message")).toBe("Новая заявка #1");
    expect(params.get("v")).toBe(VK_API_VERSION);
    expect(params.get("disable_mentions")).toBe("1");
    const randomId = Number(params.get("random_id"));
    expect(Number.isInteger(randomId)).toBe(true);
    expect(randomId).toBeGreaterThan(0);
    expect(randomId).toBeLessThan(2 ** 31);
  });

  it("random_id разный для повторных отправок", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ response: 1 }));
    await sendVk("a");
    const first = lastRequest().params.get("random_id");
    await sendVk("a");
    expect(lastRequest().params.get("random_id")).not.toBe(first);
  });

  it("обрезает сообщение до лимита VK по символам, не разрезая эмодзи", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ response: 1 }));
    await sendVk("😀".repeat(VK_MAX_LENGTH + 10));
    const message = lastRequest().params.get("message") ?? "";
    const chars = Array.from(message);
    expect(chars).toHaveLength(VK_MAX_LENGTH);
    expect(chars.at(-1)).toBe("…");
    expect(chars.at(-2)).toBe("😀");
  });

  it("ошибка VK с HTTP 200 — неуспех с кодом и текстом ошибки", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        error: {
          error_code: 917,
          error_msg: "You don't have access to this chat",
          request_params: [{ key: "access_token", value: TOKEN }],
        },
      })
    );

    const result = await sendVk("text");
    expect(result).toEqual({
      ok: false,
      error: "vk error 917: You don't have access to this chat",
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(TOKEN);
  });

  it("HTTP-ошибка — неуспех", async () => {
    fetchMock.mockResolvedValue(new Response("Bad Gateway", { status: 502 }));
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "vk http 502" });
  });

  it("ответ без response и error — неуспех", async () => {
    fetchMock.mockResolvedValue(new Response("not json", { status: 200 }));
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "vk unexpected response" });
  });

  it("таймаут — неуспех без исключения", async () => {
    fetchMock.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "timeout" });
    expect(lastRequest().init.signal).toBeInstanceOf(AbortSignal);
  });

  it("сетевая ошибка — неуспех без утечки текста ошибки", async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed ${TOKEN}`));
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "network_error" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(TOKEN);
  });

  it("без токена или peer_id канал выключен: без запроса, предупреждение один раз", async () => {
    delete env.VK_GROUP_TOKEN;
    expect(isVkEnabled()).toBe(false);
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "not_configured" });

    env.VK_GROUP_TOKEN = TOKEN;
    delete env.VK_PEER_ID;
    expect(isVkEnabled()).toBe(false);
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "not_configured" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("некорректный VK_PEER_ID — неуспех без запроса", async () => {
    env.VK_PEER_ID = "chat-1";
    await expect(sendVk("text")).resolves.toEqual({ ok: false, error: "invalid_peer_id" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("isVkEnabled — true при заданных токене и peer_id", () => {
    expect(isVkEnabled()).toBe(true);
  });
});
