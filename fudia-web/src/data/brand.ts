export const siteConfig = {
  brandName: "FudIA",
  brandSystemName: "FudIA OS",
  brandPrefix: "fud",
  brandAccent: "IA",
  brandSuffix: "OS",
  legalName: "FudIA",
  title: "Software para restaurantes, bares y cafés con IA | FudIA OS",
  tagline: "El sistema operativo con inteligencia artificial para restaurantes en Latinoamérica.",
  description:
    "FudIA OS es la plataforma con IA para restaurantes: salón, cocina KDS, POS, inventario, facturación electrónica y pedidos por QR. Prueba 1 día gratis.",
  appUrl: import.meta.env.PUBLIC_APP_URL || "https://app.fudia.pe",
  whatsappNumber: import.meta.env.PUBLIC_WHATSAPP_NUMBER || "51999999999",
  contactEmail: import.meta.env.PUBLIC_CONTACT_EMAIL || "hola@fudia.app",
  location: "Miraflores, Lima, Perú",
  region: "Latinoamérica",
  trialDays: 1,
} as const;

export const latamCountries = [
  { code: "PE", name: "Perú" },
  { code: "MX", name: "México" },
  { code: "CO", name: "Colombia" },
  { code: "CL", name: "Chile" },
  { code: "EC", name: "Ecuador" },
  { code: "AR", name: "Argentina" },
] as const;

export function getWhatsAppDemoUrl(message?: string): string {
  const text =
    message ??
    "Hola FudIA, quiero solicitar una demo para mi restaurante y probar 1 día gratis.";
  return `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

export interface NavItem {
  id: string;
  label: string;
  href: string;
  homeSection?: string;
}

export const primaryNav: NavItem[] = [
  { id: "inicio", label: "Inicio", href: "/", homeSection: "inicio" },
  { id: "gestion", label: "Tu gestión", href: "/gestion/", homeSection: "sistema" },
  { id: "funcionalidades", label: "Funcionalidades", href: "/funcionalidades/", homeSection: "modulos" },
  { id: "concierge-ia", label: "Concierge IA", href: "/concierge-ia/" },
  { id: "planes", label: "Planes", href: "/planes/", homeSection: "planes" },
];
