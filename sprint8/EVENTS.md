# Каталог будущих бизнес-событий

| Событие | Условие | Поля | Источник |
|---|---|---|---|
| `dispatch.order_claimed` | Установлен временный захват | `serviceOrderId`, `categoryId`, `dispatcherId`, `leaseSeconds` | Redis |
| `service_order.diagnosis_started` | Зафиксирован переход `queued` → `diagnosis` | `serviceOrderId`, `dispatcherId`, `changedAt` | PostgreSQL и `order_status_history` |
| `service_order.cancelled` | Зафиксирована отмена незакрытой заявки | `serviceOrderId`, `dispatcherId`, `changedAt` | PostgreSQL и `order_status_history` |

Это каталог для будущей публикации. Брокер сообщений и outbox в обязательную часть
данного спринта не входят и здесь не реализуются.
