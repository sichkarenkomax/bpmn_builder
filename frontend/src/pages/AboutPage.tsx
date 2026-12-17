import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchAbout, type AboutInfo } from '../lib/api';
import { t } from '../lib/i18n';

/** 6.5: публичная страница о стеке, лицензиях и совместимости. */
export function AboutPage() {
  const [about, setAbout] = useState<AboutInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAbout(controller.signal)
      .then(setAbout)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('Не удалось загрузить сведения о программе'));
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    document.title = t('О программе — FLOC');
    return () => {
      document.title = 'FLOC — Flow Composer';
    };
  }, []);

  return (
    <main className="about-page">
      <header className="about-page__head">
        <Link className="app-topbar__root" to="/">
          FLOC
        </Link>
        <h1 className="page-head__title">{t('О программе')}</h1>
        <p className="page-head__subtitle">
          {about?.tagline ?? t('Редактор BPMN 2.0 с совместной работой и проверками')}
        </p>
        {about ? (
          <span className="about-page__version">
            {t('Версия')} {about.version}
          </span>
        ) : null}
      </header>

      {error ? <p className="dialog__error">{error}</p> : null}

      {about ? (
        <>
          <section className="about-page__section">
            <h2>{t('Открытые проекты')}</h2>
            <div className="about-page__groups">
              {about.groups.map((group) => (
                <div key={group.title} className="about-page__group">
                  <h3>{group.title}</h3>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.name}>
                        <a href={item.url} target="_blank" rel="noreferrer">
                          {item.name}
                        </a>
                        <span>{item.version}</span>
                        <span className="about-page__license">{item.license}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <section className="about-page__section">
            <h2>{t('Совместимость')}</h2>
            <ul className="about-page__compat">
              {about.compatibility.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <footer className="about-page__footer">
            <p>
              {t('Программа собрана с помощью')} <strong>{about.built_with.join(t(' и '))}</strong>.
            </p>
            <p>{about.notes}</p>
            <a href={about.repository} target="_blank" rel="noreferrer">
              {t('Исходный код на GitHub')}{' '}
            </a>
            <Link to="/auth">{t('Ко входу')}</Link>
          </footer>
        </>
      ) : null}
    </main>
  );
}

export default AboutPage;
