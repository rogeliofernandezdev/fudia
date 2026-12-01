import {z} from 'zod';
import {env, requireEnv, hash} from './lib';
export const videoConfig = () => z.object({
  width: z.coerce.number().int().min(390).max(3840),
  height: z.coerce.number().int().min(390).max(3840),
  fps: z.coerce.number().int().min(24).max(60),
}).parse({width: env('VIDEO_WIDTH') || 1920, height: env('VIDEO_HEIGHT') || 1080, fps: env('VIDEO_FPS') || 60});

export function demoConfig(writes = false) {
  requireEnv('FUDIA_BASE_URL', 'FUDIA_DEMO_ORGANIZATION_ID', 'FUDIA_DEMO_LOCATION_ID', 'FUDIA_DEMO_ORGANIZATION_NAME', 'FUDIA_DEMO_LOCATION_NAME');
  if (env('FUDIA_DEMO_ONLY') !== 'true') throw new Error('demo_only_attestation_required');
  if (writes && env('FUDIA_ALLOW_DEMO_WRITES') !== 'true') throw new Error('demo_writes_disabled');
  const url = new URL(env('FUDIA_BASE_URL'));
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') throw new Error('https_required');
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('base_url_must_be_origin');
  return {
    baseURL: url.origin, organizationId: z.uuid().parse(env('FUDIA_DEMO_ORGANIZATION_ID')),
    locationId: z.uuid().parse(env('FUDIA_DEMO_LOCATION_ID')),
    organizationName: env('FUDIA_DEMO_ORGANIZATION_NAME'), locationName: env('FUDIA_DEMO_LOCATION_NAME'),
  };
}
export type DemoConfig = ReturnType<typeof demoConfig>;
export const scopeHash = (config: DemoConfig) => hash(`${config.baseURL}:${config.organizationId}:${config.locationId}`);
export function assertScope(context: unknown, config: DemoConfig) {
  const c = z.object({user: z.object({platformAdmin: z.boolean()}), organization: z.object({id: z.string(), name: z.string()}), location: z.object({id: z.string(), name: z.string()})}).parse(context);
  if (c.user.platformAdmin || c.organization.id !== config.organizationId || c.location.id !== config.locationId || c.organization.name !== config.organizationName || c.location.name !== config.locationName) throw new Error('demo_scope_mismatch');
}
