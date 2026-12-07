"use client";

import { getMapProvider, type RouteMapProps } from "./maps/map-provider";
import { mapProviders } from "./maps/provider-components";

/** Mapa de seguimiento de un reparto: local, punto de entrega, ruta y repartidor. */
export function RouteMap(props: RouteMapProps) {
  const Provider = mapProviders[getMapProvider()].Route;
  return <Provider {...props} />;
}
