"use client";

import "../styles/route-map.css";
import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Icon, type IconName } from "../icons";
import { readCssToken } from "../theme";
import type { Coordinates, RouteMapProps } from "./map-provider";
import { googleConfigured, loadGoogleMaps, whenMapVisible } from "./google-sdk";
import { useGoogleMap } from "./use-google-map";

type MarkerKind = "origin" | "destination" | "courier";
type Pin = { marker: google.maps.marker.AdvancedMarkerElement; root: Root };
const markerIcons: Record<MarkerKind, IconName> = { origin: "store", destination: "mapPin", courier: "motorbike" };
const markerLabels: Record<MarkerKind, string> = { origin: "Local", destination: "Punto de entrega", courier: "Repartidor" };
const key = (point: Coordinates | null) => point ? `${point.lat.toFixed(6)},${point.lng.toFixed(6)}` : "";

// Memoria efímera y acotada: remontar el seguimiento no repite la misma ruta.
const routes = new Map<string, { expires: number; result: Promise<Coordinates[]> }>();
export function googleDrivingRoute(origin: Coordinates, destination: Coordinates) {
  const routeKey = `${key(origin)}|${key(destination)}`;
  const cached = routes.get(routeKey);
  if (cached && cached.expires > Date.now()) return cached.result;
  const result = loadGoogleMaps().then(async sdk => {
    const { Route } = await sdk.importLibrary("routes") as google.maps.RoutesLibrary;
    const response = await Route.computeRoutes({ origin, destination, travelMode: "DRIVING", fields: ["path"] });
    const path = response.routes?.[0]?.path;
    if (!path?.length) throw new Error("No route");
    return path.map(point => ({ lat: point.lat, lng: point.lng }));
  });
  routes.set(routeKey, { expires: Date.now() + 300_000, result });
  if (routes.size > 50) routes.delete(routes.keys().next().value!);
  void result.catch(() => { if (routes.get(routeKey)?.result === result) routes.delete(routeKey); });
  return result;
}

export function GoogleRouteMap({ origin, destination, courier, label }: RouteMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const first = origin ?? destination ?? courier;
  const { map, markers, loading, error } = useGoogleMap(container, first ?? { lat: -12.046374, lng: -77.042793 }, 14, first !== null);
  const pins = useRef<Partial<Record<MarkerKind, Pin>>>({});
  const fitted = useRef("");
  const glide = useRef(0);
  const [routeError, setRouteError] = useState("");
  const originKey = key(origin), destinationKey = key(destination), courierKey = key(courier);

  useEffect(() => {
    const created = pins.current;
    return () => {
      window.cancelAnimationFrame(glide.current);
      for (const kind of Object.keys(created) as MarkerKind[]) {
        const pin = created[kind];
        if (pin) { pin.marker.map = null; window.setTimeout(() => pin.root.unmount(), 0); }
        delete created[kind];
      }
    };
  }, [map]);

  useEffect(() => {
    if (!map || !markers) return;
    const points: [MarkerKind, Coordinates | null][] = [["origin", origin], ["destination", destination], ["courier", courier]];
    for (const [kind, point] of points) {
      const existing = pins.current[kind];
      if (!point) {
        if (existing) { existing.marker.map = null; window.setTimeout(() => existing.root.unmount(), 0); delete pins.current[kind]; }
        continue;
      }
      if (existing) { if (kind !== "courier") existing.marker.position = point; continue; }
      const element = document.createElement("div");
      element.className = `route-map-marker is-${kind}`;
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", markerLabels[kind]);
      const root = createRoot(element);
      root.render(<Icon name={markerIcons[kind]} size={18} />);
      pins.current[kind] = { root, marker: new markers.AdvancedMarkerElement({ map, position: point, content: element, title: markerLabels[kind], zIndex: kind === "courier" ? 3 : 1 }) };
    }
    const frame = `${originKey}|${destinationKey}|${courier ? "courier" : ""}`;
    if (frame !== fitted.current) {
      fitted.current = frame;
      const available = points.flatMap(([, point]) => point ? [point] : []);
      if (available.length === 1) { map.setCenter(available[0]); map.setZoom(15); }
      else if (available.length) {
        const bounds = new google.maps.LatLngBounds();
        available.forEach(point => bounds.extend(point));
        map.fitBounds(bounds, 48);
        google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 16) map.setZoom(16); });
      }
    }
    // El encuadre depende de presencia y puntos fijos, nunca del movimiento del repartidor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, markers, originKey, destinationKey, Boolean(courier)]);

  useEffect(() => {
    if (!map || !origin || !destination) return;
    const controller = new AbortController();
    let polyline: google.maps.Polyline | undefined;
    async function draw() {
      await whenMapVisible(controller.signal);
      if (controller.signal.aborted) return;
      setRouteError("");
      polyline = new google.maps.Polyline({ map, path: [origin!, destination!], strokeColor: readCssToken("--primary-600"), strokeWeight: 5, strokeOpacity: 0.85 });
      try {
        const path = await googleDrivingRoute(origin!, destination!);
        if (!controller.signal.aborted) polyline.setPath(path);
      } catch {
        if (!controller.signal.aborted) setRouteError("No se pudo calcular la ruta por calles. Se muestra una línea entre el local y la entrega.");
      }
    }
    void draw().catch(() => undefined);
    return () => { controller.abort(); polyline?.setMap(null); };
    // Cambiar solo el repartidor o recibir objetos equivalentes no recalcula la ruta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, originKey, destinationKey]);

  useEffect(() => {
    const pin = pins.current.courier;
    if (!pin || !courier) return;
    const position = pin.marker.position;
    if (!position) return;
    const from = { lat: position.lat, lng: position.lng };
    const to = courier;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || document.visibilityState === "hidden") { pin.marker.position = to; return; }
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / 900);
      pin.marker.position = { lat: from.lat + (to.lat - from.lat) * progress, lng: from.lng + (to.lng - from.lng) * progress };
      if (progress < 1) glide.current = window.requestAnimationFrame(step);
    };
    glide.current = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(glide.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, markers, courierKey]);

  if (!googleConfigured || !first) return <div className="route-map-unavailable" role="status"><Icon name="mapPin" size={20} />
    <p>{first ? "El mapa no está disponible en este momento." : "Este pedido no tiene una ubicación en el mapa."}</p>
  </div>;

  return <div className="route-map-shell">
    <div ref={container} className="route-map-canvas" role="application" aria-label={label} />
    {loading && !error && <div className="route-map-loading" role="status" aria-label="Cargando mapa" />}
    {(error || routeError) && <p className="route-map-unavailable" role="alert">{error || routeError}</p>}
  </div>;
}
