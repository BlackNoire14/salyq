import { parseIso, addDays, toIso } from './dates.js';
import { createT } from '../../i18n/index.js';

/** Экранирование текста по RFC 5545 (раздел 3.3.11). */
function escapeText(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

const encoder = new TextEncoder();
const byteLength = (s) => encoder.encode(s).length;

/** Перенос строк длиннее 75 октетов (RFC 5545, раздел 3.1). */
function fold(line) {
  if (byteLength(line) <= 75) return line;
  const parts = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const len = byteLength(ch);
    const limit = parts.length === 0 ? 75 : 74; // продолжение начинается с пробела
    if (currentBytes + len > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
    }
    current += ch;
    currentBytes += len;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const compact = (iso) => iso.replace(/-/g, '');

/**
 * Экспорт календаря в формате iCalendar (.ics) — импортируется в Google Calendar,
 * Outlook, Apple Calendar. Каждое событие — на весь день, с напоминанием за 3 дня.
 */
export function toIcs(calendar, { now = new Date() } = {}) {
  const t = createT(calendar.lang);
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Salyq//Tax Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(t('ics.name', { year: String(calendar.year) }))}`,
    'X-WR-TIMEZONE:Asia/Almaty',
  ];
  for (const e of calendar.events) {
    const next = toIso(addDays(parseIso(e.date), 1));
    const prefix = e.kind === 'report' ? t('ics.report') : t('ics.payment');
    const description = [
      e.description,
      e.period ? t('ics.period', { value: e.period }) : null,
      e.form ? t('ics.form', { value: e.form }) : null,
      e.shifted ? t('ics.shifted', { date: e.originalDate }) : null,
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@kz-tax-service`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`,
      `DTEND;VALUE=DATE:${compact(next)}`,
      `SUMMARY:${escapeText(`${prefix} ${e.title}${e.form ? ` (${e.form})` : ''}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      `CATEGORIES:${escapeText(e.kind === 'report' ? t('ics.report').slice(1, -1) : t('ics.payment').slice(1, -1))}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText(t('ics.alarm', { title: e.title }))}`,
      'TRIGGER:-P3D',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
