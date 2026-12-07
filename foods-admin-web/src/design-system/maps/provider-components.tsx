"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "../skeleton";
import type { LocationMapProps, MapProviderName, RouteMapProps } from "./map-provider";
import type { ComponentType } from "react";

function LocationLoading() {
  return <div role="status" aria-busy="true" aria-label="Cargando mapa" style={{ display: "grid", gap: "var(--space-2)" }}>
    <Skeleton height="var(--control-height)" />
    <Skeleton height="var(--size-224)" radius="var(--radius-tile)" />
  </div>;
}

function RouteLoading() {
  return <Skeleton height="var(--size-240)" radius="var(--radius-tile)" />;
}

/** Único registro de adaptadores. Ninguna pantalla importa un SDK cartográfico. */
export const mapProviders: Record<MapProviderName, {
  Location: ComponentType<LocationMapProps>;
  Route: ComponentType<RouteMapProps>;
}> = {
  google: {
    Location: dynamic(() => import("./google-location-provider").then(module => module.GoogleLocationMap), { ssr: false, loading: LocationLoading }),
    Route: dynamic(() => import("./google-route-provider").then(module => module.GoogleRouteMap), { ssr: false, loading: RouteLoading }),
  },
  mapbox: {
    Location: dynamic(() => import("./mapbox-location-provider").then(module => module.MapboxLocationMap), { ssr: false, loading: LocationLoading }),
    Route: dynamic(() => import("./mapbox-route-provider").then(module => module.MapboxRouteMap), { ssr: false, loading: RouteLoading }),
  },
};
