export interface FaqEntry {
  category: string;
  question: string;
  answer: string;
}

export const faqEntries: FaqEntry[] = [
  {
    category: "Inteligencia Artificial",
    question: "¿Cómo trabaja FudIA con Inteligencia Artificial?",
    answer:
      "FudIA Concierge usa agentes de IA especializados en carta, pedido y servicio para atender por WhatsApp y chat web desde el QR, validando siempre precios y stock reales contra tu servidor.",
  },
  {
    category: "Inteligencia Artificial",
    question: "¿La IA puede equivocarse con un precio o plato agotado?",
    answer:
      "No. Cada plato, total y disponibilidad se verifica en tiempo real en tu sistema y exige confirmación del cliente antes de pasar a cocina.",
  },
  {
    category: "Empezar con FudIA",
    question: "¿Necesito comprar equipos especiales?",
    answer:
      "No. FudIA es 100 % multidispositivo: funciona en celulares, tablets y computadoras desde el navegador y se conecta con impresoras térmicas de 80 mm.",
  },
  {
    category: "Empezar con FudIA",
    question: "¿Cómo funciona la prueba de 14 días?",
    answer:
      "Configuramos tu local, moneda, impuestos y carta con fotos para que pruebes el flujo completo de salón, cocina, caja e IA durante 14 días sin compromiso.",
  },
  {
    category: "Fiscal y multilocal",
    question: "¿Funciona en distintos países de Latinoamérica?",
    answer:
      "Sí. Cada empresa define moneda, impuestos, series y facturación electrónica según su país, manteniendo todos sus locales en una sola cuenta.",
  },
  {
    category: "Pagos y Caja",
    question: "¿Qué hace FudIA Pay en Caja?",
    answer:
      "Es una app Android que detecta pagos entrantes de billeteras digitales locales y los reporta directo a Caja para confirmar al instante sin revisar capturas.",
  },
];
