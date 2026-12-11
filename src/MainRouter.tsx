import React, { useEffect, useState } from 'react';
import { PageCurtain, setCurtainNavigator } from './components/PageCurtain';
import LandingApp from './App';
import CatalogApp from './CatalogApp';
import { getHousesCatalog } from './lib/supabase';
import { preloadImageSet, heroImageUrls } from './lib/images';

type Route = 'landing' | 'catalog';

function getRoute(): Route {
  const { pathname, hash } = window.location;
  // El hash manda sobre el nombre de archivo: así "Inicio" (#/) vuelve a la
  // landing incluso cuando el bundle corre desde catalog.html o admin.html.
  if (hash === '#/') return 'landing';
  if (hash === '#/catalog' || hash === '#admin' || hash === '#/admin' || hash.startsWith('#/house/')) return 'catalog';
  if (pathname.endsWith('catalog.html') || pathname.endsWith('admin.html')) return 'catalog';
  return 'landing';
}

function navigateTo(target: string) {
  if (target === '/' || target === '' || target === '#/') {
    window.location.hash = '#/';
  } else if (target === '/catalog.html' || target === '#/catalog' || target === '#admin') {
    window.location.hash = '#/catalog';
  } else {
    window.location.hash = target.replace(/^#/, '');
  }
}

/**
 * Router SPA: la landing (index.html) y el catálogo (catalog.html) viven en el
 * mismo bundle para que las transiciones con cortina sean instantáneas y fluidas
 * (sin recargar la página ni volver a descargar imágenes). El admin se mantiene
 * dentro del catálogo vía hash (#admin).
 */
export default function MainRouter() {
  const [route, setRoute] = useState<Route>(getRoute);

  useEffect(() => {
    const sync = () => setRoute(getRoute());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  useEffect(() => {
    setCurtainNavigator(navigateTo);
    return () => setCurtainNavigator(null);
  }, []);

  // Cristal: quedó SOLO en el header superior y de forma PERMANENTE (sin
  // clases conmutadas durante el scroll). El parpadeo de backdrop-filter
  // on/off en cada gesto obligaba a recomponer la página entera al empezar
  // y al frenar, y era fuente de tirones.

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route]);

  // Precarga en segundo plano una parte del catálogo de Supabase + las
  // portadas visibles mientras el usuario está en la landing. Solo se cargan las
  // primeras portadas (no todas) y con poca concurrencia, para que la página
  // inicial no se sature descargando las 36 imágenes a la vez: el resto entra
  // al catálogo con loading="lazy" sin sacrificar fluidez.
  useEffect(() => {
    if (route !== 'landing') return;
    let cancelled = false;
    getHousesCatalog().then((list) => {
      if (!cancelled && list && list.length > 0) {
        preloadImageSet(heroImageUrls(list.slice(0, 9)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [route]);

  return (
    <>
      <PageCurtain effect="wipe" duration={0.45} revealOnMount />
      {route === 'catalog' ? <CatalogApp /> : <LandingApp />}
    </>
  );
}