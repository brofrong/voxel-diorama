# Voxel Diorama

Публичная витрина воксельных диорам: главная с карточками → 3D-вьюер. Новые диорамы создаёт агент по запросу пользователя — см. skill `new-diorama` (`.claude/skills/new-diorama/SKILL.md`).

Спек: `docs/superpowers/specs/2026-10-06-voxel-diorama-design.md`.

## Стек

Bun · SvelteKit 3 + Svelte 5 (runes) · Vite 8 · Three.js (`WebGPURenderer` + TSL, fallback WebGL2) · zod 4 · svelte-check. Линтер, форматтер и проверка типов — из Bun (`bun lint`, `bun fmt`, `bun check`; настройки в `bunfig.toml`), svelte-check проверяет разметку `.svelte`.

## Команды

| Команда                                     | Что делает                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`                               | dev-сервер; диорамы запекаются на лету, правки диорам прилетают во вьюер через HMR                                        |
| `bun run diorama:new <slug> "Название"`     | создать диораму из шаблона                                                                                                |
| `bun run diorama:check [slug] [--no-types]` | типы + валидация + запекание + статистика и предупреждения                                                                |
| `bun run diorama:shot <slug>`               | черновые PNG с 4 ракурсов без браузера (`--view`, `--hour`, `--season`, `--time`), пишет в `.shots/`                      |
| `bun run diorama:render <slug>`             | обои 3840×2160 с трассировкой лучей (`--size`, `--spp`, `--out`)                                                          |
| `bun run vox:import <файл.vox> <slug>`      | модель MagicaVoxel → `src/dioramas/<slug>/models/*.ts`                                                                    |
| `bun run check`                             | линтер, форматирование, типы и все тесты                                                                                  |
| `bun run format`                            | автоформатирование (`bun fmt`)                                                                                            |
| `bun run build`                             | запекание всех диорам в `static/baked` + статическая сборка в `build/`; требует `SITE_ORIGIN` (и `BASE_PATH` для подпути) |
| `bun run build:local`                       | сборка для локального `bun run preview` (`SITE_ORIGIN=http://localhost:4173`)                                             |

## Структура

- `src/engine/` — 3D-движок (Three.js), **не импортирует Svelte**. Публичное API — `#engine` (`mountDiorama`).
- `src/sdk/` — API диорам (`defineDiorama`, builder, `prefabs`), **не импортирует three**. Публичное API — `#sdk`.
- `src/tracer/` — трассировщик лучей на процессоре (не импортирует three и Svelte): запечённый свет для `.vxb`, снимки `diorama:shot`/`diorama:render`, фоторежим сайта (в воркерах). Публичное API — `#tracer`.
- `src/dioramas/<slug>/index.ts` — контент: одна папка = одна диорама, `export default defineDiorama({…})`.
- `src/lib/`, `src/routes/` — сайт (всё prerender).
- `vite/` — dev-плагины (запекание `/baked/<slug>.vxb`, приём скриншотов `POST /__dev/thumb/<slug>`).
- `scripts/` — CLI для агента. `static/thumbs/<slug>.webp` — скриншоты карточек.

## Правила

- Y вверх, целые координаты, 1 воксель = 1 единица. Чанк 32³, ≤ 255 материалов на диораму. Размер мира — до 4096 по оси и 2³⁰ вокселей в коробке (`voxel/constants.ts`); это предохранитель от опечатки, а о тяжёлых мирах предупреждает `diorama:check` (вес файла, число граней).
- `.vxb` v5 — заголовок, свет и куски мира 64³ от центра к краям, каждый сжат отдельно (`voxel/vxb.ts`, `voxel/region.ts`). `open-world.ts` строит поверхность кусков в воркерах прямо во время загрузки, но показывает мир **целиком и сразу**: фон не должен появляться после центра. Координаты граней — от начала своего куска (`packPlace` в `render/quads.ts`).
- Большой мир (сторона > 320) получает для каждого куска ещё две упрощённые версии (`halve` в `region.ts`); какую рисовать, решает `pickLevel` в `voxel-group.ts`: грубее — только когда воксель мельче пикселя экрана. Тени всегда от подробной.
- В `src/sdk` и `src/dioramas` **нельзя `Math.random`** — только `w.rng` (детерминизм запекания).
- Диорамы импортируют только `#sdk`.
- В каждой диораме обязательно `meta.author: { model, effort?, context? }` — какая ИИ её сделала (модель, effort и контекст берутся из своего системного промпта, не выдумываются). Также обязательно `meta.launchedBy: { name, url }` — кто запускал модель (https-ссылка на соцсеть/GitHub); у пользователя этого репозитория это `{ name: 'Brofrong', url: 'https://github.com/brofrong' }`, если он не сказал иначе. Оба поля выводятся на карточке главной; без них `defineDiorama` падает. Сайт на английском: `meta.title`/`description`/`tags` и весь текст интерфейса — по-английски.
- Атмосфера: `atmosphere.time` (`start`/`speed`/`cycle`, синонимы `dawn`/`day`/`sunset`/`night`), `atmosphere.sky` (`gradient`/`solid`/`realistic`/`stylized`), `particles` (`smoke`, `fire`, `sparks`, `fountain`, `pour`, `fireflies`, `snow`, `rain`, `leaves`, `mist`, `dust`), `lights` (`pointLight`). Частицы — без состояния на GPU, функция от часов анимации и seed. Качество (`low`/`medium`/`high`/авто) — настройка зрителя, не диорамы; `?capture` всегда `high` и перерисовывает кадр только при изменениях.
- Картинка: у материала `vary` — разброс оттенка между вокселями (шум в шейдере по номеру вокселя, палитру не тратит; хранится в `.vxb`). Конвейер: затенение углов (`render/corner-shade.ts`, свой GTAO вместо three) → bloom по эмиссии → tilt-shift (`camera.tiltShift`) → тонмаппинг → цветокоррекция (`GRADE` в `render/pipeline.ts`) → сглаживание (`render/edge-smooth.ts`, FXAA с яркостью в альфе). `atmosphere.haze` — воздушная перспектива (fogNode сцены), `atmosphere.backdrop` — задник из освещённых вокселей (облака, горы, облачное море).
- Кисти SDK: `blob`/`ellipsoid`/`cone`/`curve`/`shade` (мир и модели), `grass`/`flowers`/`moss`/`vines`/`island`/`waterfall` (мир). Визуальное ревью новых диорам — в цикле с агентом `diorama-critic` (`.claude/agents/`).
- Импорты: внутри `src/engine`, `src/sdk`, `scripts`, `vite` — относительные с `.ts`; в `src/lib`/`src/routes` — `#lib/...ts`, `#sdk`, `#engine`.
- Трассировщик повторяет картинку движка: меняешь небо, дымку, материалы, сезоны или задник в `src/engine` — правь и `src/tracer` (общие формулы и константы держим в `engine/atmosphere/*` и `render/look.ts`). Проверка — снимок из превью рядом с `diorama:shot`.
- `scripts/tracer/` — консольная обёртка: `bun build --compile` с AOT-компиляцией, бинарник кешируется в `.cache/tracer-<хеш>`. Горячий код: классы с явными полями, без spread и деструктуризации; данные из `postMessage`/JSON сперва в `tracer/live.ts` — иначе AOT медленнее JIT.
- Свет: при запекании лучи считают объёмную карту (небо, лампы, отскок) → она в `.vxb`, шейдер читает её как 3D-текстуру. Грани мира — 8 байт (`voxel/mesher.ts` + `render/quads.ts`), цвета — в таблице на видеокарте (`palette-atlas.ts`).
- Скорость: цель — 120 кадров/с на MacBook с Retina, **всегда в полном разрешении** (уменьшать рендер ради кадров нельзя). На WebGPU непрозрачные воксели рисует `render/raster.ts`: видеокарта сама отбирает видимые грани (пучки по 32 — `voxel/clusters.ts`, два захода по карте глубины), пишет их номера, а материал закрашивает каждый пиксель один раз. Меши остаются для теней, воды, стекла и для WebGL2, поэтому картинка обоих путей должна совпадать: меняешь вершины или пиксели в `quads.ts`/`materials.ts` — проверь оба. Пределы видеокарты молчат: слишком большой буфер или больше 65535 групп потоков по оси — и часть мира просто не рисуется, поэтому большие миры проверяй снимком, а не только счётчиком кадров.
- Грани всех мешей лежат в одной текстуре (`render/quad-store.ts`), меш — отрезок в ней. Тени — две карты вместо каскадов (`render/sun-shadow.ts`): неподвижное перерисовывается, только когда сдвинулось солнце, движущееся — каждый кадр. Сущность без `animate` считается неподвижной и почти ничего не стоит.
- Сборка мира при открытии (`assembling` в `materials.ts`) — общая для мира и сущностей: окружение вокруг сетки мира делают крупными моделями (`scale` до 4), и появляться оно должно вместе с центром, а не после.
- Шум оттенка вокселя (`voxelNoise` в `materials.ts`, `voxel/patches.ts`) повторён в `tracer/noise.ts` — правь вместе.
- Свой цикл кадров: у рендерера `frameAutoUpdate = false`, `frame()` сам зовёт `updateFrame()` — иначе снимки из скрытой вкладки выходят неполными.
- Three.js — только из `three/webgpu`, `three/tsl`, `three/addons/...`.
- SvelteKit 3: конфиг кита в `vite.config.ts`, окружение — `$app/env`.
- Скриншоты и визуальные проверки — через встроенный браузер T3 (`preview_*`), Playwright не используем.
- Тесты — `bun run test` (4 процесса; запекание диорам разбито на `content-N.test.ts`), рядом с кодом (`*.test.ts`). Перед коммитом — `bun run format && bun run check`.
- Сущности (`entities`): модели и rig'и с поведениями (`spin`, `bob`, `sway`, `orbit`, `keyframes`, `walkPath`, `wander`, `flock`, `custom`, `limbs`). Скелеты rig'а: `biped`/`quadruped`/`bird` (встроенная походка) и `custom` (любые части; двигает их `limbs`). Поза — функция от `t` и seed (детерминизм). Лицо сущности — +z, углы для авторов — в градусах.
- Мелкие воксели `w.detail` (вчетверо мельче мира, отдельный слой чанков) и поля расстояний `sdf`/`w.sdf` — для деталей и плавных форм. Дома и башни по правилам — `prefabs.building`/`prefabs.tower`.
- Режиссёрский свет `atmosphere.look` (`lightingAt` в `daycycle.ts`) не зависит от часа; `rain.top` — осадки из-под потолка (`surfaceBelow`). `lettering` — надписи, `blink` — вспышки, `sdf.lathe/tube/rotate/scale` — тела вращения и трубы. Модели-декорации (`scale` до 4) можно ставить вне сетки мира.
- Dev-сервер запекает мир отдельным процессом (`scripts/bake-one.ts`), а не через `ssrLoadModule`: тот изредка отдаёт старую версию модуля.
- Зритель: `src/engine/play/` (прогулка, облёт `camera.tour`, сборка мира, клики `onClick`, звук), сезоны — `atmosphere/seasons.ts` (перекраска зелени в шейдере), видео — `src/lib/client/photo.ts` (WebCodecs + mediabunny, покадрово через `controller.advance`).
- `src/sdk/lint.ts` — замечания к композиции в `diorama:check`: висящие кусочки, растения на воде, кадр.
- Якоря: `w.place(model, at, { name })` даёт `<name>.<якорь>`, `w.anchor(name, pos)` — свою точку; сущности ссылаются строкой (`at: 'mill.hub'`). Якоря запекаются в `.vxb`.

## Публикация

- Сайт: https://brofrong.github.io/voxel-diorama/ (GitHub Pages, репозиторий `brofrong/voxel-diorama`).
- Каждый push в `main` → `.github/workflows/deploy.yml`: `check` → `build` (`SITE_ORIGIN=https://brofrong.github.io`, `BASE_PATH=/voxel-diorama`) → проверка `build/` → деплой → smoke живого сайта. Статус: `gh run list --workflow deploy.yml -L 1`, `gh run watch`.
- Ссылки — только через `resolve()` (страницы) и `withBase()` (`#lib/paths.ts`, файлы из `static/`). Тест `src/lib/paths.test.ts` ловит атрибуты от корня, `/thumbs/`·`/baked/` вне `withBase()`/dev-ветки и сырые `src`/`.world`; `scripts/verify-build.ts` проверяет собранный HTML.
- Версии скриншотов и миров в URL — хеш содержимого (`src/lib/server/version.ts`).
