/**
 * Сборка статической версии для GitHub Pages в папку site/.
 * Копирует public/, кладёт рядом чистую бизнес-логику (src/domain, src/i18n)
 * и подменяет клиент API на браузерный (build/pages/api.js): расчёты идут на устройстве,
 * кабинет хранится в localStorage.
 */
import { cp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'site');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(join(root, 'public'), out, { recursive: true });
await cp(join(root, 'src', 'domain'), join(out, 'lib', 'domain'), { recursive: true });
await cp(join(root, 'src', 'i18n'), join(out, 'lib', 'i18n'), { recursive: true });
await cp(join(root, 'build', 'pages', 'api.js'), join(out, 'js', 'api.js'));

// Пометка о том, где хранятся данные кабинета
const notes = {
  ru: ' В онлайн-версии данные кабинета хранятся только в этом браузере.',
  kk: ' Онлайн нұсқада кабинет деректері тек осы браузерде сақталады.',
  en: ' In the online version, cabinet data is stored only in this browser.',
};
const i18nPath = join(out, 'js', 'i18n.js');
let i18n = await readFile(i18nPath, 'utf8');
const leads = [...i18n.matchAll(/'cab\.lead': '([^']*)'/g)];
if (leads.length !== 3) throw new Error(`cab.lead: ожидалось 3 строки, найдено ${leads.length}`);
['ru', 'kk', 'en'].forEach((lang, i) => {
  i18n = i18n.replace(leads[i][0], `'cab.lead': '${leads[i][1]}${notes[lang]}'`);
});
await writeFile(i18nPath, i18n);
await writeFile(join(out, '.nojekyll'), '');
console.log(`Статическая версия собрана: ${out}`);
