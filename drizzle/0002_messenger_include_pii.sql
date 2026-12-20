-- Уведомления о заявках перенесены из Telegram в беседу VK: флаг ПДн переименован
-- в `messengerIncludePii`. Согласие на передачу ПДн в Telegram не переносится на VK —
-- старый ключ удаляется, новый берёт значение по умолчанию (false) до явного включения в админке.
DELETE FROM "site_settings" WHERE "key" = 'telegramIncludePii';
