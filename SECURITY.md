# 🔐 Meat Loops security

[English](#local-use-and-self-hosting) · [Русский](#локальный-запуск)

## Local use and self-hosting

The [quick start](README.md) runs a passwordless studio at `127.0.0.1:8765`. Keep that port private. For access from other devices, put the service behind HTTPS, configure the exact public origin, require authentication and set request limits and storage quotas.

- Use the browser to import files. The web API blocks imports by server path.
- Your library is linked to a browser cookie. Clearing cookies or letting the session expire can make that library inaccessible. Save projects and original media separately.
- Keep `.meat-loops/`, the Docker data volume, session keys, music and projects out of version control. Review the file list before publishing.
- Use patched versions of Python and Docker. Check wheel hashes against PyPI and run the tests after updating dependencies.

## Reporting a vulnerability

Use **Security → Report a vulnerability** if the repository has private reporting enabled. Include the version, platform, expected behavior and actual result. Keep credentials, cookies, recordings, personal paths and project files out of public issues.

---

# 🔐 Безопасность Meat Loops

## Локальный запуск

Оба способа из [README](README.ru.md) открывают вход без пароля на `127.0.0.1:8765`. Не публикуйте этот порт в интернете. Любой, кто имеет локальный доступ, может создать рабочее пространство. Для сетевой установки нужны HTTPS, настройка публичного адреса, контроль доступа, лимиты запросов и дисковые квоты.

- По умолчанию студия принимает файлы через браузер. Веб-API запрещает импорт по пути на сервере.
- Библиотека привязана к cookie браузера. После очистки cookie или истечения сессии доступ к прежней библиотеке может пропасть. Сохраняйте проекты и оригиналы файлов отдельно.
- Храните `.meat-loops/`, Docker-том, ключ сессии, проекты и музыку вне Git. Проверяйте список файлов перед каждым релизом.
- Для запуска используйте актуальные исправленные версии Python и Docker. При обновлении зависимостей сверяйте хеши колёс PyPI и повторяйте тесты.

## Сообщить о проблеме

Используйте **Security → Report a vulnerability** в репозитории, если включены приватные отчёты. Укажите версию, платформу, ожидаемое и фактическое поведение. Не публикуйте токены, cookie, записи, личные пути или полные проекты в Issues.
