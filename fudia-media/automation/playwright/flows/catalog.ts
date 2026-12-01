import type {Role} from '../../../src/config/types';
export type OverviewFlow = {id: string; role: Role; route: string; heading: string; response: string; evidence: string[]};
export const overviewFlows: OverviewFlow[] = [
  {id: 'tables-overview', role: 'waiter', route: '/dining-room', heading: 'Salón', response: '/api/admin/orders/floor', evidence: ['src/modules/operations/salon/presentation/salon-manager.tsx']},
  {id: 'orders-overview', role: 'waiter', route: '/orders', heading: 'Pedidos', response: '/api/admin/orders', evidence: ['src/modules/operations/orders/presentation/orders-manager.tsx']},
  {id: 'kitchen-overview', role: 'kitchen', route: '/kitchen', heading: 'Cocina', response: '/api/admin/kitchen/tickets', evidence: ['src/modules/operations/kitchen/presentation/kitchen-board.tsx']},
  {id: 'cash-overview', role: 'cashier', route: '/cash', heading: 'Caja y turnos', response: '/api/admin/cash-registers', evidence: ['src/modules/operations/cash/presentation/cash-page.tsx']},
  {id: 'products-overview', role: 'admin', route: '/products', heading: 'Carta y productos', response: '/api/admin/products', evidence: ['src/modules/menu']},
  {id: 'combos-overview', role: 'admin', route: '/combos', heading: 'Menús y combos', response: '/api/admin/combos', evidence: ['src/modules/menu']},
  {id: 'recipes-overview', role: 'admin', route: '/recipes', heading: 'Recetas', response: '/api/admin/recipes', evidence: ['src/modules/menu']},
  {id: 'inventory-overview', role: 'admin', route: '/inventory', heading: 'Inventario', response: '/api/admin/inventory', evidence: ['src/modules/supply/inventory']},
  {id: 'ledger-overview', role: 'admin', route: '/stock-ledger', heading: 'Kárdex', response: '/api/admin/inventory/movements', evidence: ['src/modules/supply/inventory/presentation/kardex-page.tsx']},
  {id: 'purchases-overview', role: 'admin', route: '/purchases', heading: 'Compras', response: '/api/admin/purchase', evidence: ['src/modules/supply/purchases']},
  {id: 'expenses-overview', role: 'cashier', route: '/cash?tab=expenses', heading: 'Caja y turnos', response: '/api/admin/expenses', evidence: ['src/modules/operations/cash']},
];
