import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {repo, p, run, save, commit, hashFile} from './lib';
import {tutorialTopics} from '../src/config/catalog';

const evidence: Record<string, string[]> = {
  tables: ['foods-admin-web/src/modules/operations/tables/presentation/tables-manager.tsx', 'foods-backend/internal/modules/organizations'],
  menu: ['foods-admin-web/src/modules/concierge-web/presentation/restaurant-chat.tsx', 'docs/11_WEB_CHAT.md'],
  assistant: ['fudia-concierge/src', 'foods-admin-web/src/modules/concierge-web'],
  kitchen: ['foods-admin-web/src/modules/operations/kitchen/presentation/kitchen-board.tsx', 'foods-backend/internal/modules/kitchen'],
  inventory: ['foods-admin-web/src/modules/supply/inventory', 'foods-backend/internal/modules/inventory'],
  purchases: ['foods-admin-web/src/modules/supply/purchases', 'foods-backend/internal/modules/purchasing'],
  'fudia-pay': ['fudia-pay/app/src/main/java/com/fudia/pay', 'foods-backend/docs/16_FUDIA_PAY.md', 'foods-admin-web/src/modules/payment-devices'],
};
export async function audit() {
  const contract = await readFile(path.join(repo, 'foods-backend/api/openapi.yaml'), 'utf8');
  const routes = await readFile(path.join(repo, 'foods-admin-web/src/shared/routing/page-routes.ts'), 'utf8');
  const modules = await Promise.all(tutorialTopics.map(async ([id, name]) => {
    const paths = evidence[id] ?? ['foods-admin-web/src/modules/operations', 'foods-backend/api/openapi.yaml'];
    return {id, name, codeEvidence: await Promise.all(paths.map(async file => ({file, exists: await stat(path.join(repo, file)).then(() => true, () => false)}))), deployed: 'pending_credentials', productionEligible: false,
      limitation: id === 'delivery' ? 'Delivery propio parcial; centrales y transporte externo requieren aceptación real.' : id === 'printing' ? 'No confundir ticket operativo con comprobante fiscal. Impresora y representación fiscal requieren pruebas específicas.' : id === 'reports' ? 'Sin afirmar BI, márgenes o rentabilidad no implementados.' : id === 'menu' ? 'Carta dentro del chat web; carta_qr independiente sigue en desarrollo.' : id === 'fudia-pay' ? 'Android nativo; detecta avisos y no procesa fondos. Falta captura autorizada.' : 'La presencia de código no certifica operación en el despliegue.'};
  }));
  const report = {generatedAt: new Date().toISOString(), branch: (await run('git', ['branch', '--show-current'], repo)).trim(), commit: await commit(), contractSha256: await hashFile(path.join(repo, 'foods-backend/api/openapi.yaml')), endpoints: [...contract.matchAll(/^ {2}(\/v1\/[^:]+):/gm)].map(m => m[1]), routeCount: [...routes.matchAll(/:"\//g)].length, modules};
  await save(p('manifests/generated/repository-audit.json'), report);
  return report;
}
