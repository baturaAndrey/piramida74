import { getClientEnv } from "@/lib/env";
import { MESSENGER_TEXT_MAX, truncateText } from "./text";

// Модуль намеренно не импортирует @/lib/schema, @/lib/dates, @/lib/calculator:
// он должен собираться независимо, а данные получает плоским типом LeadForNotify.

export type LeadNotifyType = "callback" | "booking" | "promo" | "calculator" | "tournament";
export type LeadCallbackWindow = "now" | "hour" | "day" | "week";

export interface LeadQuoteForNotify {
  lines: {
    kind: "rental" | "extra" | "set" | "item";
    label: string;
    qty: number;
    unitPrice: number;
    total: number;
  }[];
  rentalTotal: number;
  foodTotal: number;
  total: number;
  perGuest: number;
  warnings: string[];
  /** Подсказки об акциях в выбранное время (скидка в расчёт не включается) */
  promoHints: string[];
  hallName: string | null;
  tables: number | null;
  /** Длительность визита в минутах (из входных данных калькулятора) */
  durationMin: number | null;
}

/** Плоское представление заявки для уведомлений (собирается из строки leads, без импорта схемы) */
export interface LeadForNotify {
  id: string; // uuid — для ссылки в админку
  number: number; // «Заявка #N»
  type: LeadNotifyType;
  sourceBlock: string; // «Шапка сайта», «Первый экран»…
  formTitle: string;
  pageUrl: string;
  name: string | null;
  phone: string | null;
  callbackWindow: LeadCallbackWindow | null;
  preferredDate: string | null; // YYYY-MM-DD
  preferredTime: string | null; // HH:mm
  guests: number | null;
  comment: string | null;
  promotionTitle: string | null;
  tournamentTitle: string | null;
  quote: LeadQuoteForNotify | null; // из quoteSnapshot (type === "calculator")
}

export interface LeadEmail {
  subject: string;
  html: string;
  text: string;
}

/** Беседа и ящик могут быть общими для клубов сети — город обязателен в каждом уведомлении */
const CITY = "Челябинск";
const EMPTY = "—";
const NBSP = " ";
const QUOTE_DISCLAIMER = "Расчёт предварительный, итог подтверждает администратор";

/**
 * Ограничения длины полей в мессенджерах: сообщение заведомо укладывается в лимит
 * (VK — 4096 символов), а ссылка на админку в конце не обрезается.
 */
const MESSENGER_COMMENT_MAX = 300;
const MESSENGER_FIELD_MAX = 200;
const MESSENGER_LINE_LABEL_MAX = 120;
/** Предупреждений и подсказок об акциях в мессенджере — не больше стольких (полный список в админке) */
const MESSENGER_NOTES_MAX = 3;
const MINUTES_PER_HOUR = 60;

export const LEAD_TYPE_LABELS: Record<LeadNotifyType, string> = {
  callback: "Обратный звонок",
  booking: "Бронирование стола",
  promo: "Акция",
  calculator: "Расчёт калькулятора",
  tournament: "Заявка на турнир",
};

/** Короткие подписи для заголовка в мессенджере: «Новая заявка #12 (калькулятор, …)» */
const LEAD_TYPE_SHORT: Record<LeadNotifyType, string> = {
  callback: "обратный звонок",
  booking: "бронирование",
  promo: "акция",
  calculator: "калькулятор",
  tournament: "турнир",
};

export const CALLBACK_WINDOW_LABELS: Record<LeadCallbackWindow, string> = {
  now: "Сейчас",
  hour: "В течение часа",
  day: "В течение дня",
  week: "На этой неделе",
};

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const MONTHS_SHORT = [
  "янв",
  "фев",
  "мар",
  "апр",
  "мая",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

// ---------------------------------------------------------------------------
// Хелперы форматирования (собственные, без Intl и @/lib/dates)
// ---------------------------------------------------------------------------

/** 19140 → «19 140 ₽» (неразрывные пробелы, округление до рубля) */
export function formatRub(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "-" : "";
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${sign}${digits}${NBSP}₽`;
}

function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** «2026-12-05» → «5 дек»; некорректная строка возвращается как есть */
function formatDateShort(value: string): string {
  const d = parseIsoDate(value);
  return d ? `${d.day} ${MONTHS_SHORT[d.month - 1]}` : value;
}

/** «2026-12-05» → «5 декабря 2026»; некорректная строка возвращается как есть */
function formatDateLong(value: string): string {
  const d = parseIsoDate(value);
  return d ? `${d.day} ${MONTHS_GENITIVE[d.month - 1]} ${d.year}` : value;
}

/** 1 гость, 2 гостя, 5 гостей, 21 гость */
function pluralGuests(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} гость`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} гостя`;
  return `${n} гостей`;
}

/** 1 позиция, 2 позиции, 5 позиций */
function pluralPositions(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} позиция`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} позиции`;
  return `${n} позиций`;
}

/** 180 → «3 ч», 210 → «3 ч 30 мин», 30 → «30 мин» */
function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;
  if (hours === 0) return `${rest} мин`;
  return rest === 0 ? `${hours} ч` : `${hours} ч ${rest} мин`;
}

/** Количество может быть дробным (стол-часы с шагом 0.5): 1.5 → «1,5» */
function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(qty).replace(".", ",");
}

/** Строка расчёта простым текстом (письмо и мессенджеры): «Пицца — 2 × 650 ₽ = 1 300 ₽» */
function quoteLineText(line: LeadQuoteForNotify["lines"][number], labelMax?: number): string {
  const label = labelMax === undefined ? line.label : truncate(line.label, labelMax);
  return `${label} — ${formatQty(line.qty)} × ${formatRub(line.unitPrice)} = ${formatRub(line.total)}`;
}

function truncate(value: string, max: number): string {
  return truncateText(value, max);
}

/** Экранирует пользовательские значения для HTML письма. `&` — первым. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Экранированное значение или «—» для пустых */
function esc(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return EMPTY;
  const str = String(value).trim();
  return str === "" ? EMPTY : escapeHtml(str);
}

function plain(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return EMPTY;
  const str = String(value).trim();
  return str === "" ? EMPTY : str;
}

/** Номер телефона для href="tel:…": только цифры и ведущий «+» */
function telHref(phone: string): string {
  const prefix = phone.trim().startsWith("+") ? "+" : "";
  return `tel:${prefix}${phone.replace(/\D/g, "")}`;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function formatWhen(
  date: string | null,
  time: string | null,
  formatDate: (v: string) => string
): string | null {
  const parts = [date ? formatDate(date) : null, time].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** Не-ПДн сводка для заголовка: «калькулятор, 8 гостей, 5 дек 19:00» */
function summary(lead: LeadForNotify): string {
  const parts = [LEAD_TYPE_SHORT[lead.type]];
  if (lead.guests !== null && lead.guests > 0) parts.push(pluralGuests(lead.guests));
  const when = formatWhen(lead.preferredDate, lead.preferredTime, formatDateShort);
  if (when) parts.push(when);
  return parts.join(", ");
}

export function adminLeadUrl(lead: Pick<LeadForNotify, "id">): string {
  return `${getClientEnv().NEXT_PUBLIC_SITE_URL}/admin/leads/${lead.id}`;
}

// ---------------------------------------------------------------------------
// Мессенджеры (VK и будущие): простой текст — разметку VK не отображает
// ---------------------------------------------------------------------------

/** Блоки сообщения разделяются пустой строкой */
const BLOCK_SEPARATOR = "\n\n";

/** Длина в code point'ах — так же считает лимит truncateText */
function textLength(value: string): number {
  return Array.from(value).length;
}

interface MessengerBlock {
  lines: string[];
  /** Можно выбросить целиком, если сообщение не влезает даже без строк заказа */
  droppable: boolean;
}

/**
 * Простой текст для мессенджеров, блоками с пустой строкой между ними:
 * заголовок → контакты → комментарий/акция/турнир → бронь → состав заказа → итоги →
 * примечания расчёта → источник (форма/блок) → ссылка на админку.
 *
 * includePii: false — без имени, телефона, комментария и названий акции/турнира; параметры брони
 * (дата, время, гости, зал) и состав заказа персональных данных не содержат и выводятся всегда.
 *
 * Длина ≤ MESSENGER_TEXT_MAX. При переполнении сокращается список позиций заказа
 * («…и ещё N позиций»), затем выбрасываются примечания и источник; заголовок, имя, телефон,
 * «Итого» и ссылка на админку сохраняются всегда.
 */
export function leadMessengerText(lead: LeadForNotify, opts: { includePii: boolean }): string {
  const field = (value: string | null, max = MESSENGER_FIELD_MAX) =>
    plain(value === null ? null : truncate(value, max));
  const row = (label: string, value: string) => `${label}: ${value}`;
  const quote = lead.quote;

  const header = [`Новая заявка #${lead.number} (${summary(lead)})`, row("Город", CITY)];

  // Телефон — отдельной строкой: VK делает номер в сообщении кликабельным
  const contact: string[] = [];
  if (opts.includePii) {
    contact.push(row("Имя", field(lead.name)), row("Телефон", field(lead.phone)));
  }
  if (lead.callbackWindow) {
    contact.push(row("Перезвонить", CALLBACK_WINDOW_LABELS[lead.callbackWindow]));
  }

  const details: string[] = [];
  if (opts.includePii) {
    if (lead.promotionTitle) details.push(row("Акция", field(lead.promotionTitle)));
    if (lead.tournamentTitle) details.push(row("Турнир", field(lead.tournamentTitle)));
    if (lead.comment) details.push(row("Комментарий", field(lead.comment, MESSENGER_COMMENT_MAX)));
  }

  const booking: string[] = [];
  if (lead.preferredDate) booking.push(row("Дата", formatDateLong(lead.preferredDate)));
  if (lead.preferredTime) booking.push(row("Время", lead.preferredTime));
  if (quote?.durationMin) booking.push(row("Длительность", formatDuration(quote.durationMin)));
  if (lead.guests !== null && lead.guests > 0) booking.push(row("Гостей", String(lead.guests)));
  if (quote?.hallName) booking.push(row("Зал", field(quote.hallName)));
  if (quote?.tables) booking.push(row("Столов", String(quote.tables)));

  const orderLines = (quote?.lines ?? []).map((line) =>
    quoteLineText(line, MESSENGER_LINE_LABEL_MAX)
  );

  const totals: string[] = [];
  const notes: string[] = [];
  if (quote) {
    if (quote.rentalTotal > 0) totals.push(row("Аренда", formatRub(quote.rentalTotal)));
    if (quote.foodTotal > 0) totals.push(row("Кухня и бар", formatRub(quote.foodTotal)));
    totals.push(row("Итого", formatRub(quote.total)));
    if (quote.perGuest > 0) totals.push(row("На гостя", formatRub(quote.perGuest)));

    const hints = quote.promoHints.slice(0, MESSENGER_NOTES_MAX);
    const warnings = quote.warnings.slice(0, MESSENGER_NOTES_MAX);
    for (const note of [...hints, ...warnings]) notes.push(`- ${field(note)}`);
    if (notes.length > 0) notes.push(QUOTE_DISCLAIMER);
  }

  const source = [row("Форма", field(lead.formTitle)), row("Блок", field(lead.sourceBlock))];
  const link = row("Открыть в админке", adminLeadUrl(lead));

  /** Собирает сообщение, показывая первые `shown` позиций заказа */
  const render = (shown: number, dropOptional: boolean): string => {
    const order: string[] = [];
    if (orderLines.length > 0) {
      order.push("Заказ:", ...orderLines.slice(0, shown).map((line) => `- ${line}`));
      const hidden = orderLines.length - shown;
      if (hidden > 0) order.push(`…и ещё ${pluralPositions(hidden)}`);
    }
    const blocks: MessengerBlock[] = [
      { lines: header, droppable: false },
      { lines: contact, droppable: false },
      { lines: details, droppable: false },
      { lines: booking, droppable: false },
      { lines: order, droppable: false },
      { lines: totals, droppable: false },
      { lines: notes, droppable: true },
      { lines: source, droppable: true },
      { lines: [link], droppable: false },
    ];
    return blocks
      .filter((block) => block.lines.length > 0 && !(dropOptional && block.droppable))
      .map((block) => block.lines.join("\n"))
      .join(BLOCK_SEPARATOR);
  };

  const full = render(orderLines.length, false);
  if (textLength(full) <= MESSENGER_TEXT_MAX) return full;

  // Сокращаем список позиций: показываем максимум целых строк, который влезает. Длина монотонно
  // растёт с числом строк (строка позиции длиннее, чем экономия в «…и ещё N»), поэтому бинпоиск.
  const fits = (dropOptional: boolean): string | null => {
    let best: string | null = null;
    let low = 0;
    let high = orderLines.length - 1;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const text = render(mid, dropOptional);
      if (textLength(text) <= MESSENGER_TEXT_MAX) {
        best = text;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return best;
  };
  const shortened = fits(false) ?? fits(true);
  if (shortened !== null) return shortened;

  // Недостижимо при текущих лимитах полей; страховка — режем тело, но не ссылку
  const minimal = render(0, true);
  const tail = `${BLOCK_SEPARATOR}${link}`;
  const body = minimal.slice(0, minimal.length - tail.length);
  return `${truncateText(body, MESSENGER_TEXT_MAX - textLength(tail))}${tail}`;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

interface EmailField {
  label: string;
  /** Уже экранированный HTML */
  html: string;
  text: string;
}

function collectEmailFields(lead: LeadForNotify): EmailField[] {
  const fields: EmailField[] = [];
  const add = (label: string, value: string | number | null) =>
    fields.push({ label, html: esc(value), text: plain(value) });

  add("Тип", LEAD_TYPE_LABELS[lead.type]);
  add("Город", CITY);
  add("Форма", lead.formTitle);
  add("Блок", lead.sourceBlock);

  const pageUrl = lead.pageUrl.trim();
  fields.push({
    label: "Страница",
    html:
      pageUrl && isHttpUrl(pageUrl)
        ? `<a href="${escapeHtml(pageUrl)}">${escapeHtml(pageUrl)}</a>`
        : esc(pageUrl),
    text: plain(pageUrl),
  });

  add("Имя", lead.name);
  const phone = lead.phone?.trim() ?? "";
  fields.push({
    label: "Телефон",
    html: phone ? `<a href="${escapeHtml(telHref(phone))}">${escapeHtml(phone)}</a>` : EMPTY,
    text: plain(phone),
  });

  if (lead.callbackWindow) add("Время звонка", CALLBACK_WINDOW_LABELS[lead.callbackWindow]);
  if (lead.preferredDate) add("Дата", formatDateLong(lead.preferredDate));
  if (lead.preferredTime) add("Время", lead.preferredTime);
  if (lead.quote?.durationMin) add("Длительность", formatDuration(lead.quote.durationMin));
  if (lead.guests !== null) add("Гостей", lead.guests);
  if (lead.promotionTitle) add("Акция", lead.promotionTitle);
  if (lead.tournamentTitle) add("Турнир", lead.tournamentTitle);
  if (lead.quote?.hallName) add("Зал", lead.quote.hallName);
  if (lead.quote?.tables !== null && lead.quote?.tables !== undefined) {
    add("Столов", lead.quote.tables);
  }
  add("Комментарий", lead.comment);
  return fields;
}

const CELL = 'style="padding:4px 8px;border:1px solid #ddd"';
const CELL_RIGHT = 'style="padding:4px 8px;border:1px solid #ddd;text-align:right"';

function quoteHtml(quote: LeadQuoteForNotify): string {
  const rows = quote.lines
    .map(
      (line) =>
        `<tr><td ${CELL}>${esc(line.label)}</td><td ${CELL_RIGHT}>${esc(line.qty)}</td>` +
        `<td ${CELL_RIGHT}>${formatRub(line.unitPrice)}</td><td ${CELL_RIGHT}>${formatRub(line.total)}</td></tr>`
    )
    .join("");
  const totals = [
    ["Аренда", quote.rentalTotal],
    ["Меню", quote.foodTotal],
    ["Всего", quote.total],
    ["На гостя", quote.perGuest],
  ] as const;
  const notes = [...quote.warnings, ...quote.promoHints];
  const warnings =
    notes.length > 0 ? `<ul>${notes.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : "";
  return [
    "<h3>Расчёт</h3>",
    '<table style="border-collapse:collapse">',
    `<thead><tr><th ${CELL}>Позиция</th><th ${CELL}>Кол-во</th><th ${CELL}>Цена</th><th ${CELL}>Сумма</th></tr></thead>`,
    `<tbody>${rows}</tbody>`,
    "</table>",
    `<p>${totals.map(([label, value]) => `<b>${label}:</b> ${formatRub(value)}`).join("<br>")}</p>`,
    warnings,
    `<p><i>${QUOTE_DISCLAIMER}</i></p>`,
  ].join("");
}

function quoteText(quote: LeadQuoteForNotify): string {
  const lines = ["", "Расчёт:"];
  for (const line of quote.lines) lines.push(`- ${quoteLineText(line)}`);
  lines.push(
    "",
    `Аренда: ${formatRub(quote.rentalTotal)}`,
    `Меню: ${formatRub(quote.foodTotal)}`,
    `Всего: ${formatRub(quote.total)}`,
    `На гостя: ${formatRub(quote.perGuest)}`
  );
  if (quote.warnings.length > 0) {
    lines.push("", "Предупреждения:", ...quote.warnings.map((w) => `- ${w}`));
  }
  if (quote.promoHints.length > 0) {
    lines.push("", "Акции:", ...quote.promoHints.map((h) => `- ${h}`));
  }
  lines.push("", QUOTE_DISCLAIMER);
  return lines.join("\n");
}

/** Полное письмо о заявке (с ПДн) для ящика клуба. */
export function leadEmail(lead: LeadForNotify): LeadEmail {
  const typeLabel = LEAD_TYPE_LABELS[lead.type];
  const title = `Заявка #${lead.number} — ${typeLabel}`;
  const subject = `${title} (${CITY})`;
  const adminUrl = adminLeadUrl(lead);
  const fields = collectEmailFields(lead);

  const html = [
    "<!DOCTYPE html>",
    '<html lang="ru"><body style="font-family:Arial,sans-serif;font-size:14px;color:#111">',
    `<h2>${escapeHtml(title)}</h2>`,
    '<table style="border-collapse:collapse">',
    fields
      .map(
        (f) =>
          `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#555">${f.label}</td>` +
          `<td style="padding:4px 0;white-space:pre-wrap">${f.html}</td></tr>`
      )
      .join(""),
    "</table>",
    lead.quote ? quoteHtml(lead.quote) : "",
    `<p><a href="${escapeHtml(adminUrl)}">Открыть заявку в админке</a></p>`,
    "</body></html>",
  ].join("");

  const text = [
    title,
    "",
    ...fields.map((f) => `${f.label}: ${f.text}`),
    lead.quote ? quoteText(lead.quote) : "",
    "",
    `Открыть заявку в админке: ${adminUrl}`,
  ].join("\n");

  return { subject, html, text };
}
