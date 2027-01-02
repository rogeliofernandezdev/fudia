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
      "Tus clientes acceden al chatbot de FudIA Concierge al escanear el QR. Sus agentes de carta, pedido y servicio consultan los precios y el stock reales antes de confirmar el pedido.",
  },
  {
    category: "Inteligencia Artificial",
    question: "¿La IA puede equivocarse con un precio o plato agotado?",
    answer:
      "No. Cada plato, total y disponibilidad se verifica en tiempo real en tu sistema y exige confirmación del cliente antes de pasar a cocina.",
  },
  {
    category: "Empezar con FudIA",
    question: "¿Necesito comprar equipos especiales o detener mi turno para empezar?",
    answer:
      "No. FudIA funciona en celulares, tablets y computadoras desde el navegador y se conecta con impresoras térmicas de 80 mm. Además, nuestro equipo importa tu carta, precios y recetas sin pausar tu operación.",
  },
  {
    category: "Empezar con FudIA",
    question: "¿Cómo funciona la prueba de 1 día?",
    answer:
      "Configuramos tu local, moneda, impuestos y carta con fotos para que pruebes el flujo completo de salón, cocina, caja e IA durante 1 día sin tarjeta ni contratos de permanencia.",
  },
  {
    category: "Fiscal y multilocal",
    question: "¿Funciona en distintos países de Latinoamérica y con facturación electrónica?",
    answer:
      "Sí. Cada empresa configura su moneda, impuestos, series y comprobantes electrónicos según su país, administrando uno o varios locales desde una misma cuenta. En Perú, los planes Impulso y Escala emiten boletas y facturas electrónicas directo a SUNAT desde Caja.",
  },
  {
    category: "Pagos y Caja",
    question: "¿Qué hace FudIA Pay en Caja?",
    answer:
      "Es una app Android que detecta pagos entrantes de billeteras digitales locales y los valida directo en Caja al instante, sin pedir ni revisar capturas de pantalla.",
  },
];
