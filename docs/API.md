# REST API

Базовый URL: `/api`. Формат — JSON (`Content-Type: application/json`). Суммы — в тенге.
Ошибки: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": ["..."] } }`.

| Код | Когда |
|---|---|
| 400 | некорректный JSON |
| 401 | нет или неверный токен |
| 404 | ресурс или маршрут не найден (в том числе чужой бизнес) |
| 409 | email уже зарегистрирован |
| 413 / 415 | слишком большое тело / не JSON |
| 422 | ошибка валидации, неизвестный режим или год |
| 429 | превышен лимит попыток входа |

Язык ответа (названия режимов и платежей, пояснения, ошибки, события календаря, праздники, тексты .ics):
параметр `?lang=kk|ru|en` или заголовок `Accept-Language`. Параметр важнее заголовка, по умолчанию `ru`.
Суммы и идентификаторы событий от языка не зависят.

## Справочные данные

- `GET /api/health` → `{ status: "ok" }`
- `GET /api/params?year=2026` → налоговые параметры года
- `GET /api/holidays?year=2026` → праздничные дни с переносами

Поддерживаются 2026 и 2027 годы. Во всех расчётных запросах и в календаре год задаёт поле `year`;
без него берётся последний год (2027), для другого года возвращается `422`.

## Калькуляторы

### `POST /api/calc/compare`
Сравнение трёх режимов.

```json
{ "year": 2026, "income": 12000000, "expenses": 3000000, "employees": 2, "salary": 250000,
  "declaredIncome": 85000, "simplifiedRate": 0.04, "inputVat": 0, "vatVoluntary": false }
```

| Поле | Описание |
|---|---|
| `year` | налоговый год: 2026 или 2027 |
| `income` | доход за год без НДС |
| `expenses` | расходы за год без ФОТ (учитываются на ОУР) |
| `employees`, `salary` | число работников и зарплата одного в месяц |
| `declaredIncome` | доход для взносов ИП за себя в месяц (по умолчанию 1 МЗП) |
| `simplifiedRate` | ставка по упрощённой декларации, 0.02–0.06 |
| `inputVat`, `vatVoluntary` | НДС к зачёту за год и добровольная регистрация |

Ответ: `{ results: [ { regime, title, eligible, reasons, lines, totals, effectiveRate, notes, burdenWithoutVat } ], recommended, explanation }`.

### `POST /api/calc/regime/:regime`
`regime` — одно из `selfEmployed`, `simplified`, `general`. Тело и результат — как у одного элемента `results`.

### `POST /api/calc/payroll`
`{ "year": 2027, "gross": 300000, "regime": "general", "applyDeduction": true }` →
`{ gross, net, deduction, ipnBase, withheld: { opv, vosms, ipn, total }, employer: { opvr, so, oosms, socialTax, total }, employerCost, totalToBudget }`.

### `POST /api/calc/self-contributions`
`{ "year": 2026, "declaredIncome": 85000 }` → взносы ИП за себя за месяц.

## Календарь

### `POST /api/calendar`
```json
{ "year": 2026, "regime": "simplified", "hasEmployees": true, "vatPayer": false,
  "income": 10000000, "employees": 1, "salary": 250000 }
```
`income`, `employees`, `salary` необязательны: если указаны, в событиях заполняется `amountHint`.

Ответ:
```json
{ "year": 2026, "profile": {...},
  "events": [ { "id": "...", "date": "2026-08-17", "originalDate": "2026-08-15", "shifted": true,
                "kind": "report", "form": "910.00", "title": "...", "description": "...",
                "period": "I полугодие 2026", "amountHint": null } ],
  "holidays": [ { "date": "2026-01-01", "name": "Новый год" } ],
  "stats": { "total": 28, "reports": 2, "payments": 26, "shifted": 12 } }
```

### `GET /api/calendar.ics?year=2027&regime=general&hasEmployees=true&vatPayer=false`
Файл iCalendar для импорта в календарные приложения.

## Аутентификация

- `POST /api/auth/register` `{ email, name, password }` → `201 { token, user }`
- `POST /api/auth/login` `{ email, password }` → `{ token, user }`
- `GET /api/auth/me` → `{ user }`

Дальше передавайте заголовок `Authorization: Bearer <token>`.

## Кабинет (требуется токен)

| Метод | Путь | Описание |
|---|---|---|
| GET | `/api/businesses` | список профилей ИП |
| POST | `/api/businesses` | создать `{ name, iin?, city?, regime, hasEmployees, vatPayer }` |
| GET / PUT / DELETE | `/api/businesses/:id` | получить, изменить, удалить |
| GET | `/api/businesses/:id/calendar?year=2027` | календарь с полем `done` у событий |
| GET | `/api/businesses/:id/calendar.ics?year=2027` | экспорт календаря бизнеса |
| PUT | `/api/businesses/:id/events/:eventId` | `{ done: true }`, отметить выполнение |
| GET | `/api/calculations` | история расчётов (последние 50) |
| POST | `/api/calculations` | `{ kind: "compare"\|"regime"\|"payroll", title, input, businessId? }`, результат считает сервер |
| DELETE | `/api/calculations/:id` | удалить расчёт |
