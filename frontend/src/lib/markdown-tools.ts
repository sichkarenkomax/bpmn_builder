import type { FormatKind } from './markdown-toolbar';
import { t } from './i18n';

/** Кнопки Markdown-панели: порядок и подписи общие для инспектора, окна и комментариев. */
export const MARKDOWN_TOOLS: { kind: FormatKind; label: string; title: string }[] = [
  { kind: 'bold', label: t('Ж'), title: t('Жирный (**текст**)') },
  { kind: 'italic', label: t('К'), title: t('Курсив (*текст*)') },
  { kind: 'code', label: '‹›', title: t('Код (`текст`)') },
  { kind: 'heading', label: t('З'), title: t('Заголовок (## текст)') },
  { kind: 'quote', label: '❝', title: t('Цитата (> текст)') },
  { kind: 'bulletList', label: '•—', title: t('Маркированный список') },
  { kind: 'orderedList', label: '1.', title: t('Нумерованный список') },
  { kind: 'checklist', label: '☑', title: t('Чек-лист (- [ ] пункт)') },
  { kind: 'link', label: '🔗', title: t('Ссылка [текст](url)') },
  { kind: 'image', label: '🖼', title: t('Изображение ![описание](url)') },
  { kind: 'codeBlock', label: '{ }', title: t('Блок кода (```)') },
  { kind: 'table', label: '▦', title: t('Таблица') },
  { kind: 'hr', label: '—', title: t('Горизонтальная линия') },
];

/** Что остаётся в одной строке; остальное уезжает в меню «Ещё» (1.5.20). */
export const PRIMARY_MARKDOWN_KINDS: FormatKind[] = ['bold', 'italic', 'code', 'link'];

export const MARKDOWN_HELP =
  t('Поддерживаются заголовки #–######, **жирный**, *курсив*, `код`, блоки ```, ') +
  t('маркированные и нумерованные списки, чек-листы, цитаты, таблицы, линии ---, ') +
  t('[ссылки](url) и ![картинки](url). Вложенные списки и HTML не поддерживаются.');
