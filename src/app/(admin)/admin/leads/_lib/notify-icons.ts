import { Mail, MessageCircle, type LucideIcon } from "lucide-react";
import type { NotifyChannelId } from "@/lib/notify/channels";

/** Иконки каналов уведомлений в списке и карточке заявки */
export const NOTIFY_CHANNEL_ICONS: Record<NotifyChannelId, LucideIcon> = {
  email: Mail,
  vk: MessageCircle,
};
