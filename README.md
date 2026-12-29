# RG OpenSpace Layout

## Актуальный пакет: [RGemployeeMap/](RGemployeeMap/)
**Сборка 76 · 0.5.5.** Одна папка, один сервер `server.cjs`, один исходник интерфейса `RGmap.html`, один формат данных. `RG_MAP_MODE=legacy`, `vk` или `both` определяет, какие маршруты включены. В режиме both один процесс обслуживает оба портала через общее хранилище планировок. Обращения формируются как черновик письма в корпоративной VK Почте. Старый адрес и прежний VK URL сохраняются.

- [Краткая инструкция ИТ: обновление/настройка](RGemployeeMap/DEPLOY.md)
- [Документация интерфейса и API](RGemployeeMap/README.md)
- [Конфигурация VK HR Tek](RGemployeeMap/VK_SETUP.md)

Не нужно переносить две папки или собирать второй HTML. VK-интерфейс формируется сервером из общего исходника после проверки JWT. Старый портал использует корпоративное ограничение доступа и серверный пароль администратора. Закрытый SDK устанавливается только для режима vk/both.

## История
- Сборка 75 (до перехода на VK Почту): [коммит cb24512](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/commit/cb245125f03f405046ba197b0c71bc647eea77a6).
- Сборка 74 (раздельные пакеты, адаптивный UI): [коммит c2fa9f1](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/commit/c2fa9f1bc32066a33f171c1debf6d59fce37b282).
- [legacy-portal](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/tree/legacy-portal) и [archive/legacy-portal-build70](https://github.com/FluffyKingRus/RG-OpenSpace-Layout/tree/archive/legacy-portal-build70) — исторические ветки, не устанавливать как новую сборку.
- `index.html` корня — историческая автономная демонстрация, не рабочее развёртывание.

Не публиковать реальные сведения сотрудников, закрытые планировки, конфигурации, пароли и резервные копии в GitHub.
