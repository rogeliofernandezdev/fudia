import type {SceneSpec, VideoSpec, Format} from './types';

const scene = (id: string, title: string, text: string, minSeconds: number, captures: string[], kind: SceneSpec['kind'] = 'screen'): SceneSpec => ({id, title, text, minSeconds, captures, kind});
export const commercialScenes: SceneSpec[] = [
  scene('01-intro', 'Tu restaurante.\nTodo conectado.', 'Descubre Fudia, la plataforma que conecta cada parte de tu restaurante.', 5, [], 'intro'),
  scene('02-operation', 'Una plataforma.\nToda tu operación.', 'Desde el primer pedido hasta el último pago, gestiona toda tu operación desde una sola plataforma.', 8, ['tables-overview', 'orders-overview', 'kitchen-overview', 'cash-overview'], 'split'),
  scene('03-qr-menu', 'Escanea. Explora.\nOrdena.', 'Tus clientes escanean el código de su mesa, descubren la carta en el chat de Fudia y eligen desde su celular.', 10, ['customer-menu', 'customer-cart']),
  scene('04-assistant', 'Una atención\nmás inteligente.', 'Con el asistente inteligente de Fudia, tus clientes pueden consultar la carta, descubrir opciones y realizar pedidos de una manera natural.', 10, ['customer-assistant', 'customer-confirmed']),
  scene('05-waiter', 'Cada pedido,\nen el momento correcto.', 'El personal recibe el aviso del nuevo pedido, revisa la mesa y envía la comanda a cocina.', 10, ['waiter-received', 'waiter-sent']),
  scene('06-kitchen', 'Una cocina\nsiempre conectada.', 'En cocina, cada comanda llega organizada. El equipo prepara los pedidos y actualiza su estado, manteniendo a todos informados.', 12, ['kitchen-received', 'kitchen-preparing', 'kitchen-ready']),
  scene('07-service', 'Una atención\nmás ágil.', 'El mozo recibe el aviso, confirma la entrega y cierra la cuenta cuando todos los productos fueron entregados.', 8, ['waiter-delivered', 'customer-bill', 'waiter-bill-closed']),
  scene('08-payments', 'Pagos digitales\nbajo control.', 'Con Fudia Pay, los avisos de Yape y Plin ayudan a identificar los pagos recibidos. Caja revisa, asocia y confirma cada pago.', 12, ['pay-detected', 'pay-associated', 'pay-confirmed']),
  scene('09-inventory', 'Controla\ncada detalle.', 'Controla tus productos, recetas, insumos, compras e inventario, y consulta los movimientos disponibles para entender mejor tu negocio.', 12, ['products-overview', 'recipes-overview', 'inventory-overview', 'purchases-overview', 'ledger-overview']),
  scene('10-connected', 'Todo tu equipo.\nUna sola plataforma.', 'Clientes, mozos, cocina y caja. Todos conectados, trabajando juntos desde una misma plataforma.', 10, ['customer-confirmed', 'waiter-received', 'kitchen-ready', 'cash-overview'], 'split'),
  scene('11-outro', 'Menos complicaciones.\nMás control.', 'Fudia. La manera inteligente de gestionar tu restaurante. Solicita una demostración.', 7, [], 'outro'),
];

export const serviceFlowScenes: SceneSpec[] = [
  scene('flow-01-intro', 'Un pedido.\nTodo conectado.', '¡Descubre Fudia! Conecta los pedidos de tus clientes, tu cocina y tu caja. ¡Todo en una sola plataforma!', 6, [], 'intro'),
  scene('flow-02-assistant', 'Una consulta.\nUna respuesta.', 'El cliente abre el chat de su mesa. Consulta al asistente y encuentra lo que quiere pedir.', 8, ['customer-assistant']),
  scene('flow-03-menu', 'El cliente elige.', 'Abre la carta, elige su plato y lo agrega al pedido. ¡Así de directo!', 10, ['customer-menu']),
  scene('flow-04-confirm', 'Revisa y confirma.', 'Revisa el producto y el total. Confirma, y el pedido llega al equipo del restaurante.', 10, ['customer-cart', 'customer-confirmed']),
  scene('flow-05-waiter', 'De la mesa\na cocina.', 'El mozo recibe el pedido de la mesa. Revisa lo solicitado y envía la comanda a cocina.', 9, ['waiter-received', 'waiter-sent']),
  scene('flow-06-kitchen', 'La preparación\ntiene seguimiento.', 'Cocina recibe la comanda e inicia la preparación. Cuando el plato está listo, actualiza su estado. ¡El equipo sigue conectado!', 12, ['kitchen-received', 'kitchen-preparing', 'kitchen-ready']),
  scene('flow-07-delivery', 'Listo. Entregado.', 'El mozo lleva el plato a la mesa y confirma la entrega. Cada pedido, con seguimiento.', 9, ['waiter-delivered']),
  scene('flow-08-bill', 'La cuenta,\nsin perder el hilo.', 'El cliente pide la cuenta desde el chat. El personal revisa el consumo y cierra la cuenta.', 9, ['customer-bill', 'waiter-bill-closed']),
  scene('flow-09-checkout', 'El mismo pedido.\nEl mismo total.', 'En caja, se revisa el mismo total y se registra el cobro de demostración. Con todo pagado y entregado, la atención termina.', 12, ['checkout-summary', 'checkout-confirmed']),
  scene('flow-10-outro', 'Menos complicaciones.\nMás control.', 'Fudia. Tu cliente, tu equipo y tu caja, conectados. ¡Menos complicaciones, más control! Solicita una demostración.', 7, [], 'outro'),
];

export const tutorialTopics = [
  ['overview', 'Introducción general a Fudia', 'Organiza la operación de tu restaurante', ['tables-overview', 'orders-overview', 'kitchen-overview', 'cash-overview']],
  ['tables', 'Mesas y códigos QR', 'Identifica cada atención desde su mesa', ['tables-overview', 'table-qr']],
  ['menu', 'Carta en el chat de Fudia', 'Consulta productos y precios vigentes', ['customer-menu', 'customer-cart']],
  ['assistant', 'Asistente inteligente', 'Consulta la carta de forma natural', ['customer-assistant', 'customer-confirmed']],
  ['mobile-order', 'Pedidos desde el celular', 'Elige, revisa y confirma tu pedido', ['customer-menu', 'customer-cart', 'customer-confirmed']],
  ['waiter', 'Revisión del pedido por el mozo', 'Lleva el pedido de la mesa a cocina', ['waiter-received', 'waiter-sent']],
  ['kitchen', 'Comandas en cocina', 'Organiza las preparaciones del equipo', ['kitchen-received', 'kitchen-preparing', 'kitchen-ready']],
  ['delivery-service', 'Seguimiento y entrega', 'Distingue un pedido listo de uno entregado', ['kitchen-ready', 'waiter-delivered']],
  ['checkout', 'Solicitud de cuenta y caja', 'Cierra la atención con su consumo real', ['customer-bill', 'waiter-bill-closed', 'checkout-summary', 'checkout-confirmed']],
  ['wallets', 'Pagos mediante Yape y Plin', 'Revisa los avisos antes de confirmar un pago', ['pay-detected', 'pay-associated', 'pay-confirmed']],
  ['fudia-pay', 'Funcionamiento de Fudia Pay', 'Conecta los avisos de tu Android con caja', ['pay-native', 'pay-detected', 'pay-associated', 'pay-confirmed']],
  ['quick-sale', 'Venta rápida', 'Registra una venta por mostrador', ['counter-products', 'counter-created', 'counter-checkout', 'counter-paid']],
  ['products', 'Productos y categorías', 'Organiza una carta fácil de mantener', ['products-overview', 'product-detail', 'product-saved']],
  ['menus', 'Menús y combos', 'Configura las opciones de tus menús', ['combos-overview', 'combo-detail', 'combo-saved']],
  ['recipes', 'Recetas e insumos', 'Relaciona tus preparaciones con sus insumos', ['recipes-overview', 'recipe-detail', 'recipe-saved']],
  ['inventory', 'Inventario y Kardex', 'Consulta existencias y trazabilidad', ['inventory-overview', 'inventory-adjustment', 'ledger-overview']],
  ['purchases', 'Gestión de compras', 'Sigue tus compras hasta su recepción', ['purchases-overview', 'purchase-created', 'purchase-received']],
  ['expenses', 'Gastos y egresos', 'Registra salidas con una categoría y un medio de pago', ['expenses-overview', 'expense-created', 'expense-detail']],
  ['delivery', 'Pedidos de delivery', 'Registra pedidos con sus datos de entrega', ['delivery-created', 'delivery-kitchen', 'delivery-dispatched']],
  ['notifications', 'Notificaciones', 'Conoce lo que requiere atención', ['waiter-notice', 'waiter-received', 'cash-notice']],
  ['printing', 'Impresión operativa', 'Entrega una representación del consumo', ['print-preview', 'print-result']],
  ['reports', 'Reportes disponibles', 'Consulta los datos que el sistema ofrece hoy', ['reports-overview', 'report-filtered', 'report-result']],
] as const;

// Each tutorial needs its own recorded actions. An overview alone cannot prove a workflow.
const actionNarration: Record<string, string> = {
  'customer-menu': 'Abre Carta en el chat. Los platos y precios corresponden al catálogo vigente del local. Busca lo que deseas pedir y revisa su disponibilidad.',
  'customer-cart': 'Abre Mi pedido. Revisa los productos, las cantidades y el total. Preparar este resumen todavía no registra un pedido.',
  'customer-confirmed': 'Cuando el resumen esté correcto, pulsa Confirmar pedido. Espera la confirmación del restaurante antes de repetir la operación.',
  'customer-assistant': 'Escribe tu consulta en la conversación. El asistente utiliza la información del restaurante para responder y ayudarte a elegir.',
  'waiter-received': 'Abre el pedido de la mesa. Revisa sus productos y su estado antes de continuar con la atención.',
  'waiter-sent': 'Utiliza Enviar comanda cuando corresponda. El pedido pasa a la cola real de preparación sin volver a registrar los productos anteriores.',
  'kitchen-received': 'Ubica la comanda de la mesa en Por preparar. Revisa los platos y sus indicaciones antes de iniciar.',
  'kitchen-preparing': 'Pulsa Iniciar en la comanda. El estado cambia a En preparación y el equipo puede seguir su avance.',
  'kitchen-ready': 'Cuando la preparación esté terminada, pulsa Marcar listo. La comanda queda disponible para la entrega del personal.',
  'waiter-delivered': 'Confirma la entrega después de llevar los productos a la mesa. Un producto listo en cocina todavía no equivale a un producto entregado.',
  'customer-bill': 'Con todos los productos entregados, el cliente puede pedir la cuenta desde el chat. El sistema utiliza el consumo real registrado.',
  'waiter-bill-closed': 'Cierra la cuenta cuando corresponda. La atención queda por cobrar y no admite nuevas rondas después del cierre.',
  'checkout-confirmed': 'Comprueba la confirmación del cobro y el saldo. La atención termina cuando la cuenta está cerrada, pagada y entregada.',
  'pay-detected': 'Revisa el aviso recibido. Verifica el medio, el importe y el remitente. Un aviso detectado todavía no es un pago confirmado en la cuenta.',
  'pay-associated': 'Selecciona la cuenta correcta. Revisa el saldo y el importe que se aplicará antes de confirmar la asociación.',
  'pay-confirmed': 'Confirma la asociación después de verificar el aviso. Fudia registra el pago en la cuenta; la aplicación no transfiere los fondos.',
};
function tutorial(id: string, title: string, benefit: string, captures: readonly string[]): VideoSpec {
  return {id: `tutorial-${id}`, name: title, group: 'tutorials', composition: `Tutorial-${id}`, format: 'horizontal', scenes: [
    scene('intro', title, `Con Fudia, ${benefit.charAt(0).toLowerCase() + benefit.slice(1)}. Veamos el flujo en un local de demostración.`, 7, [], 'intro'),
    ...captures.map((capture, index) => scene(`step-${index + 1}`, benefit, actionNarration[capture] ?? `Revisa ${title.toLowerCase()} en el local seleccionado. Esta escena requiere completar y revisar su explicación con los pasos de la captura real antes de producir el tutorial.`, 16, [capture])),
    scene('outro', 'Tu restaurante.\nTodo conectado.', 'Fudia. Solicita una demostración para conocer este flujo en tu negocio.', 7, [], 'outro'),
  ], pendingReason: captures.some(c => !actionNarration[c]) ? 'Guion de pasos pendiente de validación funcional; no producir con texto provisional.' : undefined};
}
const formats: Format[] = ['horizontal', 'vertical', 'square'];
const socialScenes = (seconds: number): SceneSpec[] => seconds === 15 ? [
  scene('intro', 'Tu restaurante.\nTodo conectado.', 'Fudia conecta la atención de tu restaurante.', 3, [], 'intro'),
  scene('operation', 'Del pedido\na cocina.', 'Revisa pedidos y organiza cada preparación desde una misma plataforma.', 7, ['waiter-received', 'kitchen-ready'], 'split'),
  scene('outro', 'Más control.\nMenos complicaciones.', 'Fudia. Solicita una demostración.', 5, [], 'outro'),
] : seconds === 30 ? [
  scene('intro', 'Tu restaurante.\nTodo conectado.', 'Descubre Fudia, la plataforma para gestionar tu restaurante.', 4, [], 'intro'),
  scene('order', 'De la mesa\na tu equipo.', 'Tus clientes eligen en el chat. El personal revisa el pedido y cocina recibe la comanda.', 11, ['customer-menu', 'waiter-received', 'kitchen-received'], 'split'),
  scene('control', 'Cada cuenta,\nbajo control.', 'Confirma la entrega, cierra la cuenta y revisa el cobro desde caja.', 10, ['waiter-delivered', 'checkout-confirmed']),
  scene('outro', 'Más control.\nMenos complicaciones.', 'Fudia. Solicita una demostración.', 5, [], 'outro'),
] : [commercialScenes[0]!, ...commercialScenes.slice(2, 8).map(s => ({...s, minSeconds: 7})), commercialScenes[10]!];

export const videos: VideoSpec[] = [
  {id: 'service-flow', name: 'Fudia · Un pedido de principio a fin', group: 'commercial', composition: 'FudiaServiceFlow', format: 'horizontal', scenes: serviceFlowScenes, targetSeconds: 102},
  {id: 'brand-preview', name: 'Prueba de marca · sin narración', group: 'preview', composition: 'FudiaBrandPreview', format: 'horizontal', scenes: [scene('brand', 'Tu restaurante.\nTodo conectado.', '', 7, [], 'intro')]},
  {id: 'commercial', name: 'Fudia · Tu restaurante, todo conectado', group: 'commercial', composition: 'FudiaCommercial', format: 'horizontal', scenes: commercialScenes, targetSeconds: 104},
  ...tutorialTopics.map(([id, title, benefit, captures]) => tutorial(id, title, benefit, captures)),
  ...[15, 30, 60].flatMap(seconds => formats.map(format => ({id: `social-${seconds}-${format}`, name: `Fudia · ${seconds} segundos · ${format}`, group: 'social' as const, composition: `FudiaSocial-${seconds}-${format}`, format, scenes: socialScenes(seconds), targetSeconds: seconds}))),
];
export function selectVideos(id?: string, group?: string) {
  const selected = videos.filter(v => id ? v.id === id : group ? v.group === group : v.id === 'commercial');
  if (!selected.length) throw new Error('video_not_found');
  return selected;
}
