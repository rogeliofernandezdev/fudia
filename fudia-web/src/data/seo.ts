import { siteConfig } from "./brand";
import { faqEntries } from "./faq";
import { planTiers } from "./plans";

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface SeoPageMeta {
  id: string;
  path: string;
  navLabel: string;
  title: string;
  description: string;
  priority: string;
  changefreq: "weekly" | "monthly";
}

export const seoPages = {
  home: {
    id: "inicio",
    path: "/",
    navLabel: "Inicio",
    title: siteConfig.title,
    description: siteConfig.description,
    priority: "1.0",
    changefreq: "weekly",
  },
  planes: {
    id: "planes",
    path: "/planes/",
    navLabel: "Planes",
    title: "Planes y precios | FudIA OS",
    description:
      "Planes desde USD 25 al mes con IA incluida. Compara Emprende, Impulso y Escala con POS, cocina KDS, inventario, facturación electrónica y 1 día gratis.",
    priority: "0.9",
    changefreq: "weekly",
  },
  demo: {
    id: "demo",
    path: "/demo/",
    navLabel: "Solicitar demo",
    title: "Prueba 1 día gratis y solicita tu demo | FudIA OS",
    description:
      "Agenda una demo en vivo de FudIA OS y prueba 1 día gratis con tu propia carta. Sin tarjeta de crédito ni instalación: opera desde cualquier dispositivo.",
    priority: "0.9",
    changefreq: "monthly",
  },
  gestion: {
    id: "gestion",
    path: "/gestion/",
    navLabel: "Tu gestión",
    title: "Tu gestión: pedidos, cocina e inventario | FudIA OS",
    description:
      "Comandas por estación KDS, mapa de mesas, caja y stock automático por receta en tiempo real. Controla toda tu operación gastronómica en un solo lugar.",
    priority: "0.8",
    changefreq: "monthly",
  },
  funcionalidades: {
    id: "funcionalidades",
    path: "/funcionalidades/",
    navLabel: "Funcionalidades",
    title: "Funcionalidades para restaurantes | FudIA OS",
    description:
      "POS, cuentas divididas, cocina KDS, FudIA Pay, facturación electrónica, compras, recetas y reportes en vivo. Todos tus módulos conectados sin doble digitación.",
    priority: "0.8",
    changefreq: "monthly",
  },
  conciergeIa: {
    id: "concierge-ia",
    path: "/concierge-ia/",
    navLabel: "Concierge IA",
    title: "Chatbot con IA para pedidos y reservas por QR | FudIA OS",
    description:
      "FudIA Concierge toma pedidos y reservas desde el QR validando carta, precios y stock reales antes de enviar cada comanda a cocina, sin comisiones.",
    priority: "0.8",
    changefreq: "monthly",
  },
} as const satisfies Record<string, SeoPageMeta>;

export const sitemapRoutes: SeoPageMeta[] = Object.values(seoPages);

export function toCanonicalHref(pathname: string, site: URL | undefined): string {
  const normalized = pathname === "/" ? "/" : pathname.endsWith("/") ? pathname : `${pathname}/`;
  return new URL(normalized, site ?? "https://fudia-os.com").href;
}

export function buildBaseGraph(
  site: URL | undefined,
  breadcrumbs?: BreadcrumbItem[],
): Record<string, unknown>[] {
  const base = site ?? new URL("https://fudia-os.com");
  const homeUrl = new URL("/", base).href;
  const logoUrl = new URL("/icon-512x512.png", base).href;
  const socialImageUrl = new URL("/screenshots/dashboard.png", base).href;

  const graph: Record<string, unknown>[] = [
    {
      "@type": "Organization",
      "@id": `${homeUrl}#organization`,
      name: siteConfig.brandSystemName,
      alternateName: [siteConfig.brandName, "Fudia OS"],
      url: homeUrl,
      logo: {
        "@type": "ImageObject",
        url: logoUrl,
        width: 512,
        height: 512,
      },
      image: socialImageUrl,
      email: siteConfig.contactEmail,
      address: {
        "@type": "PostalAddress",
        addressLocality: "Miraflores",
        addressRegion: "Lima",
        addressCountry: "PE",
      },
      areaServed: ["PE", "MX", "CO", "CL", "EC", "AR"],
    },
    {
      "@type": "WebSite",
      "@id": `${homeUrl}#website`,
      name: siteConfig.brandSystemName,
      alternateName: [siteConfig.brandName, "Fudia OS", "fudia-os.com"],
      url: homeUrl,
      inLanguage: "es",
      publisher: { "@id": `${homeUrl}#organization` },
    },
  ];

  if (breadcrumbs && breadcrumbs.length > 0) {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbs.map((crumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: crumb.name,
        item: toCanonicalHref(crumb.path, base),
      })),
    });
  }

  return graph;
}

export function buildSoftwareApplicationSchema(site: URL | undefined): Record<string, unknown> {
  const base = site ?? new URL("https://fudia-os.com");
  const homeUrl = new URL("/", base).href;
  const prices = planTiers.map((plan) => plan.monthlyPriceUsd);

  return {
    "@type": "SoftwareApplication",
    name: siteConfig.brandSystemName,
    alternateName: siteConfig.brandName,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android",
    inLanguage: "es",
    url: homeUrl,
    image: new URL("/screenshots/dashboard.png", base).href,
    description: siteConfig.description,
    publisher: { "@id": `${homeUrl}#organization` },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: String(Math.min(...prices)),
      highPrice: String(Math.max(...prices)),
      offerCount: planTiers.length,
      offers: planTiers.map((plan) => ({
        "@type": "Offer",
        name: `Plan ${plan.name}`,
        description: plan.tagline,
        price: String(plan.monthlyPriceUsd),
        priceCurrency: "USD",
        url: toCanonicalHref("/planes/", base),
      })),
    },
  };
}

export function buildFaqSchema(): Record<string, unknown> {
  return {
    "@type": "FAQPage",
    mainEntity: faqEntries.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: entry.answer,
      },
    })),
  };
}
