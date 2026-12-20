import { describe, expect, expectTypeOf, it } from "vitest";
import type { LeadType } from "@/lib/schema/enums";
import {
  leadEmail,
  leadMessengerText,
  type LeadForNotify,
  type LeadNotifyType,
} from "./lead-templates";
import { MESSENGER_TEXT_MAX } from "./text";

const NAME = "Иван Тестовый";
const PHONE = "+7 (900) 111-22-33";
const COMMENT = "Хочу стол у окна";

const lead: LeadForNotify = {
  id: "00000000-0000-4000-8000-000000000001",
  number: 42,
  type: "tournament",
  sourceBlock: "Турниры",
  formTitle: "Записаться на турнир",
  pageUrl: "https://example.test/tournaments",
  name: NAME,
  phone: PHONE,
  callbackWindow: "hour",
  preferredDate: null,
  preferredTime: null,
  guests: null,
  comment: COMMENT,
  promotionTitle: null,
  tournamentTitle: "Кубок клуба",
  quote: null,
};

const quote: NonNullable<LeadForNotify["quote"]> = {
  lines: [
    { kind: "rental", label: "Аренда стола", qty: 7, unitPrice: 600, total: 4200 },
    { kind: "item", label: "Пицца «Маргарита»", qty: 1.5, unitPrice: 650, total: 975 },
  ],
  rentalTotal: 4200,
  foodTotal: 975,
  total: 19140,
  perGuest: 2393,
  warnings: [],
  promoHints: [],
  hallName: null,
  tables: null,
  durationMin: null,
};

const calculatorLead: LeadForNotify = {
  ...lead,
  type: "calculator",
  callbackWindow: null,
  tournamentTitle: null,
  promotionTitle: "Счастливые часы",
  guests: 8,
  preferredDate: "2026-12-05",
  preferredTime: "19:00",
  quote: {
    ...quote,
    total: 5175,
    perGuest: 647,
    promoHints: [
      "В это время действует акция «Счастливые часы» (−20%) — скидка в расчёт не включена",
    ],
    hallName: "Общий зал",
    tables: 2,
    durationMin: 210,
  },
};

describe("leadMessengerText", () => {
  it("без includePii не содержит имя, телефон и комментарий", () => {
    const text = leadMessengerText(lead, { includePii: false });
    expect(text).not.toContain(NAME);
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain("900");
    expect(text).not.toContain(COMMENT);
    expect(text).not.toContain("Кубок клуба");
    // Обязательная служебная информация остаётся
    expect(text).toContain("#42");
    expect(text).toContain("Челябинск");
    expect(text).toContain(`/admin/leads/${lead.id}`);
  });

  it("с includePii содержит имя, телефон и комментарий", () => {
    const text = leadMessengerText(lead, { includePii: true });
    expect(text).toContain(NAME);
    expect(text).toContain(PHONE);
    expect(text).toContain(COMMENT);
    expect(text).toContain("Кубок клуба");
  });

  it("простой текст: без HTML-разметки и без экранирования пользовательских полей", () => {
    const text = leadMessengerText({ ...lead, name: "<b>Иван & Ко</b>" }, { includePii: true });
    expect(text).toContain("Имя: <b>Иван & Ко</b>");
    for (const markup of ["&lt;", "&amp;", "<a ", "</a>"]) expect(text).not.toContain(markup);
    expect(text.split("\n")[0]).toBe("Новая заявка #42 (турнир)");
  });

  it("укладывается в лимит мессенджера и сохраняет ссылку на админку", () => {
    const huge = "Я".repeat(MESSENGER_TEXT_MAX * 2);
    const text = leadMessengerText(
      { ...lead, name: huge, comment: huge, formTitle: huge, sourceBlock: huge },
      { includePii: true }
    );
    expect(Array.from(text).length).toBeLessThanOrEqual(MESSENGER_TEXT_MAX);
    expect(text).toMatch(new RegExp(`/admin/leads/${lead.id}$`));
    // Длинный комментарий обрезан с многоточием
    expect(text).toContain(`Комментарий: ${"Я".repeat(299)}…`);
  });

  it("сумма расчёта и окно звонка — без ПДн", () => {
    const text = leadMessengerText(
      {
        ...lead,
        type: "calculator",
        guests: 8,
        preferredDate: "2026-12-05",
        preferredTime: "19:00",
        quote: { ...quote, lines: [] },
      },
      { includePii: false }
    );
    expect(text).toContain("Новая заявка #42 (калькулятор, 8 гостей, 5 дек 19:00)");
    expect(text).toContain("Итого: 19\u00a0140\u00a0₽");
    expect(text).toContain("Перезвонить: В течение часа");
  });

  it("калькулятор с includePii: контакты, бронь, состав заказа, итоги — блоками", () => {
    const text = leadMessengerText(calculatorLead, { includePii: true });
    const lines = text.split("\n");
    // Телефон — отдельной строкой (VK делает номер кликабельным)
    expect(lines).toContain(`Телефон: ${PHONE}`);
    expect(lines).toContain(`Имя: ${NAME}`);
    expect(lines).toContain(`Комментарий: ${COMMENT}`);
    expect(lines).toContain("Акция: Счастливые часы");
    for (const expected of [
      "Дата: 5 декабря 2026",
      "Время: 19:00",
      "Длительность: 3 ч 30 мин",
      "Гостей: 8",
      "Зал: Общий зал",
      "Столов: 2",
      "Заказ:",
      "- Аренда стола — 7 × 600\u00a0₽ = 4\u00a0200\u00a0₽",
      "- Пицца «Маргарита» — 1,5 × 650\u00a0₽ = 975\u00a0₽",
      "Аренда: 4\u00a0200\u00a0₽",
      "Кухня и бар: 975\u00a0₽",
      "Итого: 5\u00a0175\u00a0₽",
      "На гостя: 647\u00a0₽",
      "Форма: Записаться на турнир",
      "Блок: Турниры",
    ]) {
      expect(lines).toContain(expected);
    }
    // Блоки разделены пустой строкой; ссылка — последней строкой
    expect(text).toContain(`\n\nИмя: ${NAME}`);
    expect(text).toContain("\n\nЗаказ:");
    expect(text).toMatch(new RegExp(`\n\nОткрыть в админке: \\S+/admin/leads/${lead.id}$`));
    expect(text).toContain("- В это время действует акция");
  });

  it("калькулятор без includePii: бронь и заказ есть, ПДн нет", () => {
    const text = leadMessengerText(calculatorLead, { includePii: false });
    expect(text).not.toContain(NAME);
    expect(text).not.toContain("900");
    expect(text).not.toContain(COMMENT);
    expect(text).not.toContain("Акция: Счастливые часы");
    expect(text).toContain("Дата: 5 декабря 2026");
    expect(text).toContain("Гостей: 8");
    expect(text).toContain("- Аренда стола — 7 × 600\u00a0₽ = 4\u00a0200\u00a0₽");
    expect(text).toContain("Итого: 5\u00a0175\u00a0₽");
  });

  it("большой заказ: позиции сокращаются целыми строками, телефон, итог и ссылка остаются", () => {
    const count = 300;
    const bigLines = Array.from({ length: count }, (_, i) => ({
      kind: "item" as const,
      label: `Позиция номер ${i + 1} ${"длинное название ".repeat(10)}`,
      qty: 2,
      unitPrice: 1000,
      total: 2000,
    }));
    const text = leadMessengerText(
      {
        ...calculatorLead,
        name: "Я".repeat(500),
        comment: "Ж".repeat(1000),
        quote: { ...quote, lines: bigLines, total: 600000 },
      },
      { includePii: true }
    );
    expect(Array.from(text).length).toBeLessThanOrEqual(MESSENGER_TEXT_MAX);
    expect(text).toContain(`Телефон: ${PHONE}`);
    expect(text).toContain("Итого: 600\u00a0000\u00a0₽");
    expect(text).toMatch(new RegExp(`/admin/leads/${lead.id}$`));
    const match = /…и ещё (\d+) позици/.exec(text);
    expect(match).not.toBeNull();
    // Строки позиций не обрываются посередине
    const shownLines = text.split("\n").filter((l) => l.startsWith("- Позиция"));
    expect(shownLines.length).toBeGreaterThan(0);
    for (const l of shownLines) expect(l).toMatch(/= 2\u00a0000\u00a0₽$/);
    expect(shownLines.length + Number(match?.[1])).toBe(count);
    // Источник помещается — выбрасывать его не потребовалось
    expect(text).toContain("Форма: Записаться на турнир");
  });
});

describe("leadEmail", () => {
  it("письмо (внутренний канал) содержит контакты", () => {
    const mail = leadEmail(lead);
    expect(mail.text).toContain(NAME);
    expect(mail.text).toContain(PHONE);
  });

  it("экранирует HTML в пользовательских полях", () => {
    const mail = leadEmail({ ...lead, name: "<b>x</b>" });
    expect(mail.html).not.toContain("<b>x</b>");
    expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("LeadNotifyType", () => {
  it("совпадает с enum lead_type схемы", () => {
    // Модуль уведомлений не импортирует схему (собирается независимо) — синхронность
    // типов проверяется здесь: расхождение ломает typecheck.
    expectTypeOf<LeadNotifyType>().toEqualTypeOf<LeadType>();
  });
});
