import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendLeadNotifications } from "./lead-notifications";
import type { LeadForNotify } from "./lead-templates";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  sendVk: vi.fn(),
  isVkEnabled: vi.fn(),
}));

vi.mock("./email", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("./vk", () => ({ sendVk: mocks.sendVk, isVkEnabled: mocks.isVkEnabled }));

const lead: LeadForNotify = {
  id: "00000000-0000-4000-8000-000000000002",
  number: 7,
  type: "callback",
  sourceBlock: "Шапка сайта",
  formTitle: "Обратный звонок",
  pageUrl: "https://example.test/",
  name: "Пётр",
  phone: "+79001112233",
  callbackWindow: "now",
  preferredDate: null,
  preferredTime: null,
  guests: null,
  comment: null,
  promotionTitle: null,
  tournamentTitle: null,
  quote: null,
};

beforeEach(() => {
  mocks.sendEmail.mockReset().mockResolvedValue({ ok: true });
  mocks.sendVk.mockReset().mockResolvedValue({ ok: true });
  mocks.isVkEnabled.mockReset().mockReturnValue(true);
});

describe("sendLeadNotifications", () => {
  it("отправляет email и в VK, статус по каждому каналу", async () => {
    const status = await sendLeadNotifications(lead, { includePii: true });
    expect(status).toEqual({
      email: { ok: true, at: expect.any(String) },
      vk: { ok: true, at: expect.any(String) },
    });
    expect(mocks.sendVk).toHaveBeenCalledTimes(1);
    const text = mocks.sendVk.mock.calls[0]?.[0] as string;
    expect(text).toContain("Новая заявка #7");
    expect(text).toContain("+79001112233");
  });

  it("includePii: false — текст для VK без телефона", async () => {
    await sendLeadNotifications(lead, { includePii: false });
    const text = mocks.sendVk.mock.calls[0]?.[0] as string;
    expect(text).not.toContain("+79001112233");
    expect(text).not.toContain("Пётр");
  });

  it("выключенный VK пропускается без запроса — «не настроено»", async () => {
    mocks.isVkEnabled.mockReturnValue(false);
    const status = await sendLeadNotifications(lead, { includePii: true });
    expect(mocks.sendVk).not.toHaveBeenCalled();
    expect(status.vk).toEqual({ ok: false, error: "not_configured", at: expect.any(String) });
    expect(status.email?.ok).toBe(true);
  });

  it("сбой VK не мешает email, и наоборот", async () => {
    mocks.sendVk.mockRejectedValue(new Error("boom"));
    let status = await sendLeadNotifications(lead, { includePii: true });
    expect(status.email?.ok).toBe(true);
    expect(status.vk).toEqual({ ok: false, error: "boom", at: expect.any(String) });

    mocks.sendVk.mockResolvedValue({ ok: true });
    mocks.sendEmail.mockImplementation(() => {
      throw new Error("smtp down");
    });
    status = await sendLeadNotifications(lead, { includePii: true });
    expect(status.email).toEqual({ ok: false, error: "smtp down", at: expect.any(String) });
    expect(status.vk?.ok).toBe(true);
  });

  it("ошибка VK из ответа API попадает в статус", async () => {
    mocks.sendVk.mockResolvedValue({ ok: false, error: "vk error 917: no access" });
    const status = await sendLeadNotifications(lead, { includePii: true });
    expect(status.vk).toEqual({
      ok: false,
      error: "vk error 917: no access",
      at: expect.any(String),
    });
  });
});
