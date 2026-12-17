import { Link } from 'react-router-dom';
import { t } from '../lib/i18n';

export function NotFoundPage() {
  return (
    <section className="page page--centered">
      <div className="empty-state">
        <span className="page-head__eyebrow">{t('Страница')}</span>
        <h1 className="page-head__title">404</h1>
        <p className="empty-state__text">{t('Такой страницы нет.')}</p>
        <Link className="btn btn--primary" to="/d/new">
          {t('К диаграмме')}{' '}
        </Link>
      </div>
    </section>
  );
}
