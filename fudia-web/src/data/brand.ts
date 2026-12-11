export const siteConfig = {
  brandName: "FudIA",
  brandSystemName: "FudIA OS",
  brandPrefix: "fud",
  brandAccent: "IA",
  brandSuffix: "OS",
  legalName: "FudIA",
  tagline: "El sistema operativo con inteligencia artificial para restaurantes en Latinoamérica.",
  description:
    "FudIA combina Inteligencia Artificial conversacional (FudIA Concierge por QR y WhatsApp) con el sistema operativo completo para restaurantes en Latinoamérica: Dashboard en vivo, salón, POS, cocina (KDS), caja, inventario, FudIA Pay y facturación electrónica por país.",
  appUrl: import.meta.env.PUBLIC_APP_URL || "https://app.fudia.pe",
  whatsappNumber: import.meta.env.PUBLIC_WHATSAPP_NUMBER || "51999999999",
  contactEmail: import.meta.env.PUBLIC_CONTACT_EMAIL || "hola@fudia.app",
  location: "Miraflores, Lima, Perú",
  region: "Latinoamérica",
  trialDays: 14,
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
    "Hola FudIA, quiero solicitar una demo para mi restaurante y probar los 14 días gratis.";
  return `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

export interface NavItem {
  id: string;
  label: string;
  href: string;
}

export const primaryNav: NavItem[] = [
  { id: "inicio", label: "Inicio", href: "#inicio" },
  { id: "sistema", label: "Producto", href: "#sistema" },
  { id: "ia", label: "IA", href: "#ia" },
  { id: "modulos", label: "Módulos", href: "#modulos" },
  { id: "planes", label: "Planes", href: "#planes" },
  { id: "preguntas", label: "Preguntas", href: "#preguntas" },
];
