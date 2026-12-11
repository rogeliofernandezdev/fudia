export interface FaqEntry {
  category: string;
  question: string;
  answer: string;
}

export const faqEntries: FaqEntry[] = [
  {
    category: "Empezar con FudIA",
    question: "¿Necesito comprar equipos especiales para usar FudIA?",
    answer:
      "No. FudIA funciona desde el navegador en celulares (desde 390 px), tablets y computadoras que ya tienes. Puedes usar impresoras térmicas de 80 mm para comandas y tickets operativos.",
  },
  {
    category: "Empezar con FudIA",
    question: "¿Cómo funciona la prueba gratuita de 14 días?",
    answer:
      "Configuramos tu empresa, moneda, impuestos, primer local, usuarios y carta inicial para que pruebes el flujo real de salón, cocina, caja y Dashboard durante 14 días antes de elegir tu plan.",
  },
  {
    category: "Fiscal y multilocal",
    question: "¿FudIA funciona en distintos países de Latinoamérica?",
    answer:
      "Sí. Cada empresa configura sus perfiles fiscales por país con su propia moneda, impuestos, series y adaptador de facturación electrónica, manteniendo una operación unificada en todos tus locales.",
  },
  {
    category: "Fiscal y multilocal",
    question: "¿La facturación electrónica retrasa la atención en Caja?",
    answer:
      "No. La emisión electrónica se integra de forma opcional desde el plan Impulso y se procesa de manera asíncrona con trazabilidad y reintentos, para que el cobro en hora punta nunca se detenga.",
  },
  {
    category: "Canales y pagos",
    question: "¿Qué hace el chatbot FudIA Concierge desde el QR?",
    answer:
      "Cada mesa o mostrador tiene un QR permanente que abre el chatbot web del local. El cliente consulta tu carta real con fotos y precios actualizados, arma su pedido y lo confirma para enviarlo directo a tu cocina y caja.",
  },
  {
    category: "Canales y pagos",
    question: "¿Cómo ayuda FudIA Pay con pagos por billeteras digitales?",
    answer:
      "FudIA Pay es una app Android complementaria que detecta notificaciones entrantes de billeteras digitales locales y las envía a Caja dentro de FudIA para que el cajero confirme el pago al instante sin pedir capturas.",
  },
  {
    category: "Operación",
    question: "¿Puedo manejar varios locales desde una misma cuenta?",
    answer:
      "Sí. FudIA es multiempresa y multilocal: cada local mantiene sus propias mesas, cajas, stock, series de comprobantes y reportes, y puedes cambiar de sede desde la barra superior según tus permisos.",
  },
];
