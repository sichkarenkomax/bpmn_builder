/** Комментарии-аннотации (1.3.8): группировка по элементам и подписи автора. */

import type { DiagramComment } from './api';
import { t } from './i18n';

export const COMMENT_OVERLAY_TYPE = 'bs-comment';

/** Локальный режим без входа пишет автора `local`; свой id тоже показываем как «Вы». */
export function commentAuthorLabel(authorId: string | null, currentUserId?: string | null): string {
  if (!authorId || authorId === 'local' || authorId === currentUserId) {
    return t('Вы');
  }
  return authorId;
}

/** Текст и удаление доступны автору, владельцу диаграммы и администратору (4.2). */
export function canModifyComment(
  comment: DiagramComment,
  currentUserId: string | null,
  diagramOwnerId: string | null,
  isAdmin: boolean,
): boolean {
  if (!currentUserId) {
    return false;
  }
  return isAdmin || currentUserId === diagramOwnerId || currentUserId === comment.author_id;
}

/** Открытые (не решённые) обсуждения по id элемента — для маркеров на холсте. */
export function groupOpenComments(comments: DiagramComment[]): Map<string, DiagramComment[]> {
  const threads = new Map<string, DiagramComment[]>();
  for (const comment of comments) {
    if (!comment.element_id || comment.resolved_at) {
      continue;
    }
    const thread = threads.get(comment.element_id);
    if (thread) {
      thread.push(comment);
    } else {
      threads.set(comment.element_id, [comment]);
    }
  }
  return threads;
}

export function commentsForElement(
  comments: DiagramComment[],
  elementId: string | null,
): DiagramComment[] {
  if (!elementId) {
    return [];
  }
  return comments.filter((comment) => comment.element_id === elementId);
}

export function openCommentCount(comments: DiagramComment[]): number {
  return comments.filter((comment) => comment.element_id && !comment.resolved_at).length;
}

/** Компактное время сообщения: сегодня — часы, иначе дата. */
export function formatCommentTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  return sameDay
    ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}
