/** Общий лимит длины уведомления в мессенджерах — наименьший среди подключённых (VK: 4096 символов) */
export const MESSENGER_TEXT_MAX = 4096;

const ELLIPSIS = "…";

/**
 * Обрезает текст до `max` символов по code point'ам (не разрезает суррогатные пары эмодзи);
 * при обрезке последний символ заменяется на «…».
 */
export function truncateText(text: string, max: number): string {
  if (max <= 0) return "";
  if (text.length <= max) return text; // быстрый путь: code point'ов не больше, чем UTF-16 единиц
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max - 1).join("")}${ELLIPSIS}`;
}
