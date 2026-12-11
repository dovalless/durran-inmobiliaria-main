import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  Gem,
  MapPin,
  Phone,
  Mail,
  CheckCircle2,
  Building2,
  Zap,
  Ruler,
  ShieldCheck,
  Home,
  PenTool,
  KeyRound,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  Heart,
  Bell,
  MessageCircle,
} from 'lucide-react';
import { DuranLogo } from './components/DuranLogo';
import { AiChatbot } from './components/AiChatbot';
import Magnet from './components/reactbits/Magnet';
import { HeroCarousel } from './components/HeroCarousel';
import { curtainNavigate } from './components/PageCurtain';
import { UserAvatarButton } from './components/UserAvatarButton';
import { AuthModal } from './components/AuthModal';
import {
  getCustomerSession,
  signOut as customerSignOut,
  type CustomerUser,
} from './lib/customer-auth';
import { buildWaMe } from './lib/conversion';
import { getSiteSettings, DEFAULT_SITE_SETTINGS, getHousesCatalog, invalidateHousesCache, invalidateSiteSettingsCache } from './lib/supabase';
import { optimizeImageUrl, stripStorageTransform } from './lib/images';
import type { HouseProject } from './types';

const TRUST_METRICS = [
  { value: '+450', label: 'Obras Exclusivas' },
  { value: '10 Años', label: 'Garantía Total' },
  { value: 'A+', label: 'Eficiencia Energética' },
  { value: '100%', label: 'Precio Cerrado' },
  { value: '30 Días', label: 'Primera Entrega' },
  { value: '+15', label: 'Arquitectos Asociados' },
];

// Las primeras 3 métricas quedan en el hero; las otras 3 van al marquee (sin duplicar).
const MARQUEE_METRICS = TRUST_METRICS.slice(3);

// Gradiente dorado/bronce para texto (el `.gradient-gold` histórico es azul, así que
// el dorado real son utilidades arbitrarias de Tailwind, sin tocar index.css).
const GOLD_TEXT_LIGHT =
  'bg-[linear-gradient(100deg,#8c6d3f_0%,#c9a35f_55%,#e0c078_100%)] bg-clip-text text-transparent';
const GOLD_TEXT_DARK =
  'bg-[linear-gradient(100deg,#c9a35f_0%,#e0c078_55%,#f2d98e_100%)] bg-clip-text text-transparent';

const PROCESS_STEPS = [
  {
    icon: PenTool,
    step: '01',
    title: 'Diseño de Autor',
    description: 'Anteproyecto y diseño a medida según tu terreno, estilo y presupuesto con arquitectos de renombre.',
  },
  {
    icon: Ruler,
    step: '02',
    title: 'Presupuesto Cerrado',
    description: 'Contrato con precio cerrado, plazos garantizados y desglose transparente de cada partida de obra.',
  },
  {
    icon: Building2,
    step: '03',
    title: 'Construcción Monitoreada',
    description: 'Dirección de obra con monitoreo en tiempo real por app privada y calidad certificada etapa por etapa.',
  },
  {
    icon: KeyRound,
    step: '04',
    title: 'Entrega y Supervisión Final',
    description: 'Entrega final con limpieza, garantía estructural extendida de 10 años y total tranquilidad.',
  },
];

export default function LandingApp() {
  // Contenido editable de la portada (foto + textos) desde el panel admin.
  const [siteSettings, setSiteSettings] = useState({ ...DEFAULT_SITE_SETTINGS });
  // Catálogo real de Supabase para poder mostrar la obra seleccionada en portada.
  const [houses, setHouses] = useState<HouseProject[]>([]);
  // Cuenta de cliente (sesión compartida con el catálogo vía localStorage).
  const [customerUser, setCustomerUser] = useState<CustomerUser | null>(() => getCustomerSession());
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  // Mini-formulario "Solicitar asesoría" de la sección contacto.
  const [advisorName, setAdvisorName] = useState('');
  const [advisorPhone, setAdvisorPhone] = useState('');
  // Carrusel de Servicios: índice de la diapositiva actual.
  const [servicesIdx, setServicesIdx] = useState(0);

  const loadSiteData = () => {
    invalidateSiteSettingsCache();
    getSiteSettings().then(setSiteSettings);
  };

  const loadCatalog = () => {
    invalidateHousesCache();
    getHousesCatalog().then((list) => {
      if (list && list.length > 0) setHouses(list);
    });
  };

  useEffect(() => {
    loadSiteData();
    loadCatalog();
    // Si el usuario guarda cambios en el admin (otra pestaña) y vuelve aquí,
    // se recarga la portada con la obra elegida sin necesidad de refrescar a mano.
    const onFocus = () => {
      loadSiteData();
      loadCatalog();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Obra elegida desde el admin para la portada (evita textos duplicados).
  // Si el admin no eligió ninguna (o la obra ya no existe), se usa la obra más
  // reciente del catálogo para que el carrusel SIEMPRE muestre las fotos de un
  // proyecto real en lugar de una sola imagen estática.
  const heroProperty = useMemo(() => {
    const wanted = (siteSettings.heroPropertyId || '').trim();
    const wantedLower = wanted.toLowerCase();
    return (
      houses.find((h) => h.id === wanted) ||
      houses.find((h) => (h.id || '').toLowerCase() === wantedLower) ||
      houses.find((h) => (h.code || '').trim().toLowerCase() === wantedLower) ||
      houses[0] ||
      null
    );
  }, [houses, siteSettings.heroPropertyId]);

  // Imágenes del carrusel: TODAS las fotos de la obra seleccionada (portada +
  // galería, sin duplicados). Si no hay obra elegida, usa la foto manual.
  const heroImages = useMemo(() => {
    if (heroProperty) {
      const imgs: string[] = [];
      if (heroProperty.heroImage) imgs.push(heroProperty.heroImage);
      if (Array.isArray(heroProperty.galleryImages)) {
        heroProperty.galleryImages.forEach((g) => {
          if (g && !imgs.includes(g)) imgs.push(g);
        });
      }
      const optimized = imgs.map((u) => optimizeImageUrl(u, 1400, 80, 875)).filter(Boolean);
      if (optimized.length > 0) return optimized;
    }
    const fallback = optimizeImageUrl(siteSettings.heroImageUrl, 1400, 80, 875);
    return [fallback || siteSettings.heroImageUrl];
  }, [heroProperty, siteSettings.heroImageUrl]);

  const heroBadge = heroProperty?.code || siteSettings.heroBadge;
  const heroTitle = heroProperty?.title || siteSettings.heroTitle;
  const heroSubtitle = heroProperty?.subtitle || siteSettings.heroSubtitle || '';

  const handleNavigateToCatalog = (e: React.MouseEvent) => {
    e.preventDefault();
    curtainNavigate('#/catalog');
  };

  // Auth de cliente: repinta navbar y bloque del hero tras registrarse/iniciar sesión.
  const handleCustomerAuthenticated = useCallback(() => {
    setCustomerUser(getCustomerSession());
  }, []);

  const handleCustomerSignOut = useCallback(() => {
    customerSignOut();
    setCustomerUser(null);
    setIsAuthModalOpen(false);
  }, []);

  // Mini-formulario de asesoría: abre WhatsApp con el mensaje precargado (lead real).
  const handleAdvisorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = advisorName.trim();
    if (!name) return;
    window.open(buildWaMe({ action: 'visit', name }), '_blank', 'noopener,noreferrer');
  };

  // Carrusel de la sección Servicios: si el admin eligió una obra, se usa su galería
  // completa; si no, cae a las fotos manuales legacy (services_image_url) o a las
  // obras del catálogo; si no hay nada, se muestra el panel tipográfico.
  const servicesSlides = useMemo(() => {
    const prop = siteSettings.servicesGalleryPropertyId;
    const house = prop ? houses.find((h) => h.id === prop) : null;
    if (house) {
      const imgs = [house.heroImage, ...(house.galleryImages || [])].filter(Boolean);
      if (imgs.length) return imgs.map((u) => optimizeImageUrl(u, 900, 80, 1250));
    }
    const legacy = [siteSettings.servicesImageUrl, siteSettings.servicesImageUrl2]
      .filter(Boolean)
      .filter((u) => u);
    if (legacy.length) return legacy.map((u) => optimizeImageUrl(u, 900, 80, 1250));
    const cat = [houses[0]?.heroImage, houses[1]?.heroImage].filter(Boolean);
    return cat.map((u) => optimizeImageUrl(u, 900, 80, 1250));
  }, [
    siteSettings.servicesGalleryPropertyId,
    siteSettings.servicesImageUrl,
    siteSettings.servicesImageUrl2,
    houses,
  ]);

  const servicesGalleryProperty = useMemo(() => {
    const prop = siteSettings.servicesGalleryPropertyId;
    if (!prop) return null;
    return houses.find((h) => h.id === prop) || null;
  }, [siteSettings.servicesGalleryPropertyId, houses]);

  const servicesGalleryName = useMemo(() => {
    return servicesGalleryProperty?.title || '';
  }, [servicesGalleryProperty]);

  const servicesGallerySubtitle = useMemo(() => {
    return servicesGalleryProperty?.subtitle || servicesGalleryProperty?.style || '';
  }, [servicesGalleryProperty]);

  // Auto-avance del carrusel cada 5 s; se reinicia si cambia la obra o el número de fotos.
  useEffect(() => {
    if (servicesSlides.length < 2) return;
    const t = window.setInterval(
      () => setServicesIdx((i) => (i + 1) % servicesSlides.length),
      5000
    );
    return () => window.clearInterval(t);
  }, [servicesSlides.length]);

  return (
    <div className="min-h-screen font-sans relative overflow-x-hidden isolate bg-[#f6f0e4] text-[#1c1917]">
      {/* Navbar */}
      <header className="sticky top-0 z-40 w-full luxury-glass-nav text-[#1c1917] transition-all">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 h-24 flex items-center justify-between">
          <div className="cursor-pointer transform hover:scale-105 transition-transform" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <DuranLogo className="h-14 sm:h-16" variant="dark" />
          </div>

          {/* Navigation links editoriales */}
          <nav className="hidden md:flex items-center gap-8">
            <a
              href="/"
              className="text-[11px] font-grotesk font-bold uppercase tracking-[0.28em] text-[#0214a4] link-couture"
            >
              Inicio
            </a>
            <a
              href="/catalog.html"
              onClick={handleNavigateToCatalog}
              className="text-[11px] font-grotesk font-bold uppercase tracking-[0.28em] text-[#4a443a] hover:text-[#0214a4] transition-colors"
            >
              Catálogo & Buscador
            </a>
            <a
              href="#proceso"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('proceso')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="text-[11px] font-grotesk font-bold uppercase tracking-[0.28em] text-[#4a443a] hover:text-[#0214a4] transition-colors"
            >
              Cómo Trabajamos
            </a>
            <a
              href="#contacto"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('contacto')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="text-[11px] font-grotesk font-bold uppercase tracking-[0.28em] text-[#4a443a] hover:text-[#0214a4] transition-colors"
            >
              Contacto
            </a>
          </nav>

          <div className="flex items-center gap-4">
            {/* Cuenta: Registrarse / Iniciar sesión */}
            <UserAvatarButton
              user={customerUser}
              onOpenAuth={() => setIsAuthModalOpen(true)}
              onSignOut={handleCustomerSignOut}
            />

            {/* Explorar Obras */}
            <Magnet magnetStrength={6} padding={60}>
              <button
                onClick={handleNavigateToCatalog}
                className="btn-couture-luxury px-5 py-2.5 bg-[#141312] hover:bg-[#26221d] text-[#f6f0e4] font-bold text-[11px] tracking-widest uppercase flex items-center gap-2 transition-all hover:scale-105 active:scale-95"
              >
                <span>Explorar Obras</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#c9a35f]" />
              </button>
            </Magnet>
          </div>
        </div>
      </header>

      {/* Hero Section - Exaggerated Minimalism / Editorial Luxury */}
      <section className="relative overflow-hidden pt-10 sm:pt-16 pb-12 sm:pb-20 lg:pt-24 lg:pb-28 z-10">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 lg:gap-8 items-center">
            <motion.div
              initial={{ opacity: 0, y: 40, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-7 sm:space-y-9 text-left lg:col-span-6 xl:col-span-6"
            >
              <span className="eyebrow eyebrow-hairline text-[#0214a4]">
                Arquitectura Residencial de Alta Gama
              </span>

              <h1 className="text-hero-display font-display tracking-tight text-[#141312]">
                Asesoría e{' '}
                <span className="text-[#0214a4]">Inversión Segura</span>
              </h1>

              <p className="text-[15px] sm:text-lg leading-snug sm:leading-relaxed font-normal max-w-2xl text-[#4a443a]">
                En <strong className="text-[#0214a4] font-bold">DURÁN Inmobiliaria</strong> creamos legados arquitectónicos. Residencias exclusivas diseñadas con estándares internacionales de eficiencia energética y acabados de lujo supremo.
              </p>

              <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-5 pt-2">
                <button
                  onClick={handleNavigateToCatalog}
                  className="btn-couture-luxury w-full sm:w-auto px-6 sm:px-9 py-3 sm:py-4 rounded-2xl bg-[#0214a4] hover:bg-[#1e2fbb] text-white font-bold text-[13px] sm:text-sm tracking-wider uppercase flex items-center justify-center gap-3 shadow-xl shadow-[#0214a4]/25 transition-all hover:scale-105"
                >
                  <span>Ver Buscador de Obras</span>
                  <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <a
                  href="#contacto"
                  className="w-full sm:w-auto px-6 sm:px-9 py-3 sm:py-4 rounded-2xl border border-[#1c1917]/15 bg-white/40 hover:bg-white/70 font-bold text-[13px] sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 text-[#1c1917] transition-all"
                >
                  <Phone className="w-4 h-4 text-[#8c6d3f]" />
                  <span>Agenda Privada</span>
                </a>
              </div>

              <div className="couture-card rounded-2xl px-5 sm:px-7 py-5 border-t-2 border-t-[#c9a35f]/60">
                {customerUser ? (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-grotesk font-bold text-[#141312]">
                        Hola, {customerUser.name?.split(' ')[0] || 'bienvenido'}
                      </p>
                      <p className="text-xs text-[#6b6458]">
                        Guardamos tus favoritos y alertas aquí.
                      </p>
                    </div>
                    <a
                      href="#/catalog"
                      onClick={handleNavigateToCatalog}
                      className="link-couture text-xs font-bold uppercase tracking-wider text-[#0214a4]"
                    >
                      Ver mis favoritos
                    </a>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
                    <div className="space-y-1">
                      <span className="text-[10px] font-grotesk font-bold uppercase tracking-[0.22em] text-[#0214a4]">
                        Cuenta DURÁN
                      </span>
                      <p className="text-sm text-[#4a443a] flex items-center gap-2 flex-wrap">
                        <Heart className="w-4 h-4 text-[#c9a35f]" /> Guarda favoritos
                        <span className="text-[#c9a35f]">·</span>
                        <Bell className="w-4 h-4 text-[#c9a35f]" /> Recibe alertas
                      </p>
                    </div>
                    <button
                      onClick={() => setIsAuthModalOpen(true)}
                      className="btn-couture-luxury shrink-0 px-6 py-3 rounded-xl bg-[#0214a4] hover:bg-[#1e2fbb] text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2"
                    >
                      <UserPlus className="w-4 h-4" />
                      Registrarse / Iniciar sesión
                    </button>
                  </div>
                )}
              </div>

              <a
                href="#proceso"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('proceso')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="link-couture inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0214a4] pt-2"
              >
                Descubre cómo trabajamos
                <ChevronDown className="w-4 h-4" />
              </a>

              <div className="grid grid-cols-3 divide-x divide-[#1c1917]/10 pt-2">
                <div className="pr-2 sm:pr-6">
                  <span className={`block text-2xl sm:text-4xl font-cinzel leading-none ${GOLD_TEXT_LIGHT}`}>+450</span>
                  <span className="block text-[10px] sm:text-xs font-grotesk font-bold tracking-[0.2em] uppercase leading-tight mt-2 text-[#6b6458]">Obras Exclusivas</span>
                </div>
                <div className="px-2 sm:px-6">
                  <span className="block text-2xl sm:text-4xl font-cinzel leading-none text-[#141312]">10 Años</span>
                  <span className="block text-[10px] sm:text-xs font-grotesk font-bold tracking-[0.2em] uppercase leading-tight mt-2 text-[#6b6458]">Garantía Total</span>
                </div>
                <div className="pl-2 sm:pl-6">
                  <span className="block text-2xl sm:text-4xl font-cinzel leading-none text-[#141312]">A+</span>
                  <span className="block text-[10px] sm:text-xs font-grotesk font-bold tracking-[0.2em] uppercase leading-tight mt-2 text-[#6b6458]">Eficiencia Energética</span>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 30 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 1, ease: [0.22, 1, 0.36, 1] }}
              className="relative lg:col-span-6 xl:col-span-6"
            >
              {/* Marco de lujo: aura luminosa difusa + anillo de cristal fino */}
              <div className="relative">
                <div className="absolute -inset-4 sm:-inset-5 rounded-[3.5rem] bg-gradient-to-tr from-[#c9a35f]/40 via-[#8c6d3f]/20 to-transparent opacity-80 pointer-events-none" />
                <div className="relative rounded-[2rem] sm:rounded-[2.4rem] overflow-hidden bg-slate-950 ring-1 ring-white/15 shadow-[0_50px_120px_-25px_rgba(20,16,8,0.5)] h-80 sm:h-[540px] lg:h-[640px] xl:h-[720px]">
                  <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent pointer-events-none" />
                  <HeroCarousel
                    images={heroImages}
                    alt={heroTitle}
                    height="100%"
                    interval={4200}
                    badge={heroBadge}
                    title={heroTitle}
                    subtitle={heroSubtitle}
                  />
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Metrics Marquee Strip (solo las 3 métricas que NO están en el hero) */}
      <section className="relative z-10 py-12 bg-[#131416] border-y border-white/10 overflow-hidden">
        <div className="relative">
          <div className="marquee-track gap-14 pr-14">
            {[...MARQUEE_METRICS, ...MARQUEE_METRICS].map((m, idx) => (
              <div key={idx} className="flex items-center gap-5 shrink-0 px-2">
                <span className="text-3xl sm:text-4xl font-cinzel text-[#f6f0e4]">{m.value}</span>
                <span className="text-xs font-grotesk font-bold uppercase tracking-wider text-[#b9af9c]">{m.label}</span>
                <span className="w-px h-6 bg-[#c9a35f]/70 ml-6" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Empresa / Presentación Section */}
      <section id="empresa" className="py-32 border-t relative z-10 bg-[#fdf8ef] border-[#1c1917]/10">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-20">
            <span className="eyebrow eyebrow-hairline text-[#0214a4]">
              Legado y Prestigio
            </span>
            <h2 className="text-section-display font-display tracking-tight text-[#141312]">
              Arquitectura <em className="italic text-[#c9a35f]">Sin Concesiones</em>
            </h2>
            <p className="text-base sm:text-lg leading-relaxed text-[#4a443a]">
              Cada proyecto de DURÁN es una obra maestra de diseño y funcionalidad, concebido exclusivamente para clientes exigentes que buscan distinción y durabilidad absoluta.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-80px' }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="couture-card p-10 rounded-3xl border border-[#1c1917]/10 transition-all duration-500 hover:-translate-y-2 hover:shadow-2xl"
            >
              <div className="w-16 h-16 rounded-2xl bg-[#0214a4]/10 flex items-center justify-center text-[#0214a4] mb-8 border border-[#0214a4]/20">
                <Gem className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-display mb-4 text-[#141312]">Diseño de Autor</h3>
              <p className="text-sm leading-relaxed text-[#4a443a]">
                Espacios diáfanos, dobles alturas, iluminación cenital y conexiones fluidas entre interior y exterior diseñadas por arquitectos de renombre.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-80px' }}
              transition={{ delay: 0.12, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="bg-[#131416] text-[#f6f0e4] p-10 rounded-3xl border-t-2 border-t-[#c9a35f]/60 transition-all duration-500 hover:-translate-y-2 hover:shadow-2xl"
            >
              <div className="w-16 h-16 rounded-2xl bg-[#c9a35f]/15 flex items-center justify-center text-[#e0c078] mb-8 border border-[#c9a35f]/30">
                <Building2 className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-display mb-4">Ingeniería Antisísmica</h3>
              <p className="text-sm leading-relaxed text-[#b9af9c]">
                Cálculos estructurales de máxima seguridad con hormigón armado H-30, plateas de fundación y acero certificado de primera línea.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-80px' }}
              transition={{ delay: 0.24, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="couture-card p-10 rounded-3xl border border-[#1c1917]/10 transition-all duration-500 hover:-translate-y-2 hover:shadow-2xl"
            >
              <div className="w-16 h-16 rounded-2xl bg-[#0214a4]/10 flex items-center justify-center text-[#0214a4] mb-8 border border-[#0214a4]/20">
                <Zap className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-display mb-4 text-[#141312]">Eficiencia A+ & Domótica</h3>
              <p className="text-sm leading-relaxed text-[#4a443a]">
                Aislamiento térmico superior, climatización por suelo radiante, paneles solares integrados y domótica de control total desde tu smartphone.
              </p>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Cómo Trabajamos / Proceso Section */}
      <section id="proceso" className="py-32 relative z-10 overflow-hidden bg-[#f3ecdb]">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-20">
            <span className="eyebrow eyebrow-hairline text-[#0214a4]">
              Metodología DURÁN
            </span>
            <h2 className="text-section-display font-display tracking-tight text-[#141312]">
              Cómo Construimos{' '}
              <span className={`font-cinzel ${GOLD_TEXT_LIGHT}`}>Tu Hogar</span>
            </h2>
            <p className="text-base sm:text-lg text-[#4a443a]">
              Un proceso transparente, certificado y sin sorpresas, de la primera idea hasta la entrega de las llaves.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {PROCESS_STEPS.map((step, idx) => (
              <motion.div
                key={step.step}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-80px' }}
                transition={{ delay: idx * 0.1, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                className={`group relative couture-card rounded-3xl p-8 border-t border-t-[#c9a35f]/40 transition-all duration-500 hover:-translate-y-2 hover:shadow-2xl ${
                  idx % 2 === 1 ? 'md:mt-6' : ''
                }`}
              >
                <span className="absolute top-6 right-8 text-5xl font-cinzel text-[#c9a35f]/25 group-hover:text-[#c9a35f]/60 transition-colors">
                  {step.step}
                </span>
                <div className="w-14 h-14 rounded-2xl bg-[#0214a4]/10 flex items-center justify-center text-[#0214a4] mb-6 border border-[#0214a4]/20 transition-all">
                  <step.icon className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-display mb-3 text-[#141312]">{step.title}</h3>
                <p className="text-xs leading-relaxed text-[#4a443a]">
                  {step.description}
                </p>
              </motion.div>
            ))}
          </div>

          <div className="flex justify-center pt-14">
            <button
              onClick={handleNavigateToCatalog}
              className="btn-couture-luxury px-10 py-4 rounded-2xl bg-[#141312] hover:bg-[#26221d] text-[#f6f0e4] font-bold text-sm tracking-wider uppercase flex items-center gap-3 shadow-xl shadow-[#141312]/20 transition-all hover:scale-105"
            >
              <ShieldCheck className="w-5 h-5 text-[#c9a35f]" />
              <span>Explorar Catálogo y Precios</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </section>

      {/* Servicios */}
      <section id="servicios" className="py-32 relative z-10 bg-[#131416] text-[#f6f0e4]">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
            <div className="space-y-8">
              <span className="eyebrow eyebrow-hairline text-[#e0c078]">
                Servicio Integral DURÁN
              </span>
              <h2 className="text-section-display font-display tracking-tight text-[#f6f0e4]">
                Experiencia Inmobiliaria{' '}
                <em className="italic text-[#e0c078]">sin Preocupaciones</em>
              </h2>
              <p className="text-base leading-relaxed text-[#b9af9c]">
                Nos ocupamos de todo el ciclo de vida de tu propiedad: anteproyecto, permisos municipales, dirección de obra, ejecución y entrega con limpieza final.
              </p>

              <div className="space-y-4 pt-2">
                <div className="flex items-center gap-4">
                  <CheckCircle2 className="w-6 h-6 text-[#c9a35f] flex-shrink-0" />
                  <span className="text-sm font-bold text-[#ede7da]">Presupuesto cerrado por contrato y plazos garantizados.</span>
                </div>
                <div className="flex items-center gap-4">
                  <CheckCircle2 className="w-6 h-6 text-[#c9a35f] flex-shrink-0" />
                  <span className="text-sm font-bold text-[#ede7da]">Monitoreo de obra en tiempo real mediante app privada.</span>
                </div>
                <div className="flex items-center gap-4">
                  <CheckCircle2 className="w-6 h-6 text-[#c9a35f] flex-shrink-0" />
                  <span className="text-sm font-bold text-[#ede7da]">Garantía estructural extendida por 10 años.</span>
                </div>
                <div className="flex items-center gap-4">
                  <CheckCircle2 className="w-6 h-6 text-[#c9a35f] flex-shrink-0" />
                  <span className="text-sm font-bold text-[#ede7da]">Financiamiento flexible y separación desde la primera semana.</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4 pt-6">
                <button
                  onClick={handleNavigateToCatalog}
                  className="btn-couture-luxury w-full sm:w-auto px-9 py-4 rounded-2xl bg-[#f6f0e4] hover:bg-white text-[#141312] font-bold text-sm tracking-wider uppercase flex items-center gap-3 transition-all hover:scale-105"
                >
                  <span>Explorar Catálogo y Precios</span>
                  <ArrowRight className="w-5 h-5 text-[#8c6d3f]" />
                </button>
                <a
                  href="#contacto"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('contacto')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="w-full sm:w-auto px-9 py-4 rounded-2xl border border-white/20 hover:bg-white/5 font-bold text-sm tracking-wider uppercase flex items-center justify-center gap-2 text-[#f6f0e4] transition-all"
                >
                  <Phone className="w-4 h-4 text-[#c9a35f]" />
                  <span>Solicitar Asesoría</span>
                </a>
              </div>
            </div>

            {/* Carrusel editorial de Servicios: obra elegida (galería) → fotos legacy → panel tipográfico */}
            <div className="relative max-w-lg mx-auto md:mx-0 md:justify-self-end">
              {servicesSlides.length ? (
                <>
                  <div className="relative rounded-3xl overflow-hidden ring-1 ring-[#c9a35f]/30 aspect-[4/5]">
                    <AnimatePresence initial={false} mode="sync">
                      <motion.img
                        key={servicesSlides[servicesIdx % servicesSlides.length]}
                        src={servicesSlides[servicesIdx % servicesSlides.length]}
                        alt={servicesGalleryName || 'Servicios DURÁN'}
                        loading="lazy"
                        decoding="async"
                        initial={{ opacity: 0, scale: 1.04 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.8, ease: 'easeInOut' }}
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(e) => {
                          const orig = stripStorageTransform((e.target as HTMLImageElement).src);
                          if ((e.target as HTMLImageElement).src !== orig) {
                            (e.target as HTMLImageElement).src = orig;
                          }
                        }}
                      />
                    </AnimatePresence>

                    {/* Flechas (solo en hover) */}
                    {servicesSlides.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="Foto anterior"
                          onClick={() =>
                            setServicesIdx((i) =>
                              (i - 1 + servicesSlides.length) % servicesSlides.length
                            )
                          }
                          className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg bg-[#141312]/70 text-[#f6f0e4] flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity backdrop-blur-sm border border-[#c9a35f]/30"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Foto siguiente"
                          onClick={() => setServicesIdx((i) => (i + 1) % servicesSlides.length)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg bg-[#141312]/70 text-[#f6f0e4] flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity backdrop-blur-sm border border-[#c9a35f]/30"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {/* Puntos */}
                    {servicesSlides.length > 1 && (
                      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                        {servicesSlides.map((_, i) => (
                          <button
                            key={i}
                            type="button"
                            aria-label={`Ir a la foto ${i + 1}`}
                            onClick={() => setServicesIdx(i)}
                            className={`h-1.5 rounded-full transition-all ${
                              i === servicesIdx
                                ? 'w-5 bg-[#c9a35f]'
                                : 'w-1.5 bg-white/30 hover:bg-white/60'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Caption */}
                  <div className="mt-4 flex items-start justify-between gap-4">
                    <div>
                      <span className="font-grotesk text-xs uppercase tracking-[0.28em] text-[#b9af9c] block">
                        {servicesGalleryName || 'Galería DURÁN'}
                      </span>
                      {servicesGallerySubtitle && (
                        <p className="font-cinzel text-sm text-[#c9a35f] mt-1 tracking-wide">
                          {servicesGallerySubtitle}
                        </p>
                      )}
                    </div>
                    {servicesSlides.length > 1 && (
                      <span className="font-grotesk text-[11px] font-bold tracking-[0.2em] text-[#c9a35f] shrink-0 pt-0.5">
                        {String(servicesIdx + 1).padStart(2, '0')} /{' '}
                        {String(servicesSlides.length).padStart(2, '0')}
                      </span>
                    )}
                  </div>

                  {/* Thumbnails de galería de la obra seleccionada */}
                  {servicesGalleryProperty?.galleryImages && servicesGalleryProperty.galleryImages.length > 1 && (
                    <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                      {servicesGalleryProperty.galleryImages.map((img, i) => {
                        const src = optimizeImageUrl(img, 200, 70, 140);
                        const isActive = src === servicesSlides[servicesIdx % servicesSlides.length];
                        return (
                          <button
                            key={i}
                            type="button"
                            aria-label={`Ver foto ${i + 1}`}
                            onClick={() => {
                              const idx = servicesSlides.indexOf(src);
                              if (idx >= 0) setServicesIdx(idx);
                            }}
                            className={`shrink-0 w-14 h-10 rounded-lg overflow-hidden border-2 transition-all ${
                              isActive
                                ? 'border-[#c9a35f] scale-105 shadow-md shadow-[#c9a35f]/30'
                                : 'border-white/20 opacity-60 hover:opacity-100'
                            }`}
                          >
                            <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-3xl border border-white/10 bg-[#0d0e10] flex items-end justify-center p-8 aspect-[4/5] ring-1 ring-[#c9a35f]/20">
                  <span className="font-cinzel text-xl text-[#c9a35f] text-center leading-relaxed">
                    Colección
                    <br />
                    Privada
                    <br />
                    2026
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Contacto Section */}
      <section id="contacto" className="py-32 border-t relative z-10 bg-[#fdf8ef] border-[#1c1917]/10">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="max-w-3xl mx-auto text-center space-y-4 mb-20">
            <span className="eyebrow eyebrow-hairline text-[#0214a4]">
              Atención Exclusiva
            </span>
            <h2 className="text-section-display font-display tracking-tight text-[#141312]">
              Comienza Tu <em className="italic text-[#c9a35f]">Proyecto</em>
            </h2>
            <p className="text-base sm:text-lg text-[#4a443a]">
              Agenda una reunión privada con nuestros directores de proyecto en nuestras oficinas exclusivas.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="couture-card p-10 rounded-3xl border border-[#1c1917]/10 text-center space-y-4 transition-all hover:scale-105 hover:shadow-2xl">
              <div className="w-16 h-16 rounded-2xl bg-[#c9a35f]/15 text-[#8c6d3f] mx-auto flex items-center justify-center border border-[#c9a35f]/30">
                <MapPin className="w-7 h-7" />
              </div>
              <h3 className="font-display text-xl text-[#141312]">Oficinas Centrales</h3>
              <p className="text-xs leading-relaxed text-[#6b6458]">
                Moca, Provincia Espaillat, República Dominicana
              </p>
            </div>

            <div className="couture-card p-10 rounded-3xl border border-[#1c1917]/10 text-center space-y-4 transition-all hover:scale-105 hover:shadow-2xl">
              <div className="w-16 h-16 rounded-2xl bg-[#c9a35f]/15 text-[#8c6d3f] mx-auto flex items-center justify-center border border-[#c9a35f]/30">
                <Phone className="w-7 h-7" />
              </div>
              <h3 className="font-display text-xl text-[#141312]">Línea Directa / WhatsApp</h3>
              <p className="text-sm font-grotesk font-bold text-[#141312]">
                829-853-0986
              </p>
            </div>

            <div className="couture-card p-10 rounded-3xl border border-[#1c1917]/10 text-center space-y-4 transition-all hover:scale-105 hover:shadow-2xl">
              <div className="w-16 h-16 rounded-2xl bg-[#c9a35f]/15 text-[#8c6d3f] mx-auto flex items-center justify-center border border-[#c9a35f]/30">
                <Mail className="w-7 h-7" />
              </div>
              <h3 className="font-display text-xl text-[#141312]">Correo Electrónico</h3>
              <p className="text-sm font-grotesk font-bold text-[#141312]">
                jfdjuanduran@gmail.com
              </p>
            </div>
          </div>

          {/* Mini-formulario: nombre + WhatsApp → abre WhatsApp con mensaje precargado */}
          <div className="max-w-2xl mx-auto mt-14">
            <form
              onSubmit={handleAdvisorSubmit}
              className="couture-card rounded-3xl border border-[#1c1917]/10 p-8 sm:p-10"
            >
              <div className="flex flex-col sm:flex-row items-stretch gap-3 sm:gap-4">
                <div className="flex-1">
                  <label htmlFor="advisor-name" className="block text-[10px] font-grotesk font-bold uppercase tracking-[0.2em] text-[#0214a4] mb-2">
                    Tu nombre
                  </label>
                  <input
                    id="advisor-name"
                    type="text"
                    required
                    value={advisorName}
                    onChange={(e) => setAdvisorName(e.target.value)}
                    placeholder="Nombre completo"
                    className="w-full px-4 py-3 rounded-xl bg-white/60 border border-[#1c1917]/15 text-sm text-[#141312] placeholder:text-[#6b6458]/60 focus:outline-none focus:border-[#0214a4] focus:ring-1 focus:ring-[#0214a4]/30"
                  />
                </div>
                <div className="flex-1">
                  <label htmlFor="advisor-phone" className="block text-[10px] font-grotesk font-bold uppercase tracking-[0.2em] text-[#0214a4] mb-2">
                    WhatsApp
                  </label>
                  <input
                    id="advisor-phone"
                    type="tel"
                    required
                    value={advisorPhone}
                    onChange={(e) => setAdvisorPhone(e.target.value)}
                    placeholder="Tu número de WhatsApp"
                    className="w-full px-4 py-3 rounded-xl bg-white/60 border border-[#1c1917]/15 text-sm text-[#141312] placeholder:text-[#6b6458]/60 focus:outline-none focus:border-[#0214a4] focus:ring-1 focus:ring-[#0214a4]/30"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-couture-luxury px-8 py-3 rounded-xl bg-[#141312] hover:bg-[#26221d] text-[#f6f0e4] font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 self-end"
                >
                  <MessageCircle className="w-4 h-4 text-[#c9a35f]" />
                  Solicitar Asesoría
                </button>
              </div>
              <p className="text-[11px] text-[#6b6458] mt-3">
                Toca el botón y tu mensaje llega directo a nuestro equipo por WhatsApp. Sin llamadas, sin esperas.
              </p>
            </form>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-5 pt-14">
            <button
              onClick={handleNavigateToCatalog}
              className="btn-couture-luxury px-9 py-4 rounded-2xl bg-[#141312] hover:bg-[#26221d] text-[#f6f0e4] font-bold text-sm tracking-wider uppercase flex items-center gap-3 shadow-xl shadow-[#141312]/20 transition-all hover:scale-105"
            >
              <Home className="w-5 h-5 text-[#c9a35f]" />
              <span>Ver Obras Disponibles</span>
              <ArrowRight className="w-5 h-5" />
            </button>
            <a
              href="https://wa.me/18298530986"
              target="_blank"
              rel="noopener noreferrer"
              className="px-9 py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm tracking-wider uppercase flex items-center gap-2 shadow-2xl shadow-emerald-600/40 transition-all hover:scale-105"
            >
              <MessageCircle className="w-5 h-5" />
              <span>WhatsApp Directo</span>
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 border-t relative z-10 bg-[#0d0e10] border-white/10 text-[#b9af9c]">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] font-grotesk font-semibold tracking-[0.22em] uppercase">
          <div>
            © {new Date().getFullYear()} DURÁN Inmobiliaria. Todos los derechos reservados.
          </div>
          <div className="flex items-center gap-8">
            <a href="/" className="hover:text-[#e0c078] transition-colors">Exclusiva</a>
            <a href="#proceso" onClick={(e) => { e.preventDefault(); document.getElementById('proceso')?.scrollIntoView({ behavior: 'smooth' }); }} className="hover:text-[#e0c078] transition-colors">Proceso</a>
            <a href="/catalog.html" onClick={handleNavigateToCatalog} className="hover:text-[#e0c078] transition-colors">Catálogo y Buscador</a>
          </div>
        </div>
      </footer>

      {/* Floating AI Chatbot Assistant */}
      <AiChatbot />

      {/* Modal login/registro de la portada (misma sesión que el catálogo) */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthenticated={handleCustomerAuthenticated}
      />
    </div>
  );
}
