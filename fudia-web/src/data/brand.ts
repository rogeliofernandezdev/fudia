export const siteConfig = {
  brandName: "FudIA OS",
  brandPrefix: "fud",
  brandAccent: "IA",
  brandSuffix: "OS",
  legalName: "FudIA OS",
  tagline: "El sistema operativo para restaurantes en Latinoamérica.",
  description:
    "FudIA OS es el sistema operativo SaaS multiempresa para restaurantes en Latinoamérica: Dashboard en vivo, POS, mesas, cocina (KDS), caja, inventario, chatbot web por QR (FudIA Concierge), FudIA Pay y facturación electrónica por país.",
  appUrl: import.meta.env.PUBLIC_APP_URL || "https://app.fudia.pe",
  whatsappNumber: import.meta.env.PUBLIC_WHATSAPP_NUMBER || "51999999999",
  contactEmail: import.meta.env.PUBLIC_CONTACT_EMAIL || "hola@fudia.app",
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
    "Hola, quiero solicitar una demo de FudIA OS para mi restaurante y probar los 14 días gratis.";
  return `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

export interface NavItem {
  id: string;
  label: string;
  href: string;
}

export const primaryNav: NavItem[] = [
  { id: "inicio", label: "Inicio", href: "#inicio" },
  { id: "bondades", label: "Bondades", href: "#bondades" },
  { id: "sistema", label: "FudIA OS", href: "#sistema" },
  { id: "modulos", label: "Módulos", href: "#modulos" },
  { id: "planes", label: "Planes", href: "#planes" },
  { id: "preguntas", label: "Preguntas", href: "#preguntas" },
];
