# RG OpenSpace Layout

## Рабочие ветки
- **main** — новый корпоративный портал VK HR Tek. Сборка 71 (0.5.0), интеграционный кандидат.
- [legacy-portal](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/tree/legacy-portal) — поддержка старого портала, сборка 70.
- [archive/legacy-portal-build70](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/tree/archive/legacy-portal-build70) — неизменяемая полная копия сборки 70 с резервными HTML.
- backup/integration-1c-2026-12-08 — исторический пакет 1С.

## Пакеты
- **[RGemployeeMapVK/](RGemployeeMapVK/README.md)** — новый VK-пакет, WidgetSDK, JWT/UIService, персональные права, файловое хранилище, тесты. Требуются доступ к закрытому SDK, конфигурация клиента/виджета и проверка на стенде.
- index.html — автономная функциональная база.
- RGemployeeMap/ — прежний пакет, оставлен без изменений для совместимости ссылок. Новые правки старого портала вносить в legacy-portal; на новый портал устанавливать только RGemployeeMapVK.

## Правила
Архив не изменять. Общие исправления карты переносить в обе рабочие ветки отдельно; интеграционные слои не смешивать. Не переносить реальные данные сотрудников, внутренние планировки и секреты в публичный GitHub.
