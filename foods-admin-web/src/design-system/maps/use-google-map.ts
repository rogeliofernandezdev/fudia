"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Coordinates } from "./map-provider";
import { googleConfigured, googleMapId, loadGoogleMaps, onGoogleAuthenticationFailure, whenMapVisible } from "./google-sdk";

export function useGoogleMap(container: RefObject<HTMLDivElement | null>, center: Coordinates, zoom: number, enabled = true) {
  const initial = useRef({ center, zoom });
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [markers, setMarkers] = useState<google.maps.MarkerLibrary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { initial.current = { center, zoom }; });

  useEffect(() => {
    if (!googleConfigured || !enabled || !container.current) return;
    const element = container.current;
    const controller = new AbortController();
    let current: google.maps.Map | undefined;
    let idle: google.maps.MapsEventListener | undefined;
    let observer: ResizeObserver | undefined;
    let timer: number | undefined;
    const unsubscribe = onGoogleAuthenticationFailure(() => {
      if (controller.signal.aborted) return;
      setLoading(false);
      setError("No se pudo autorizar Google Maps. Revisa la configuración del servicio.");
    });
    async function create() {
      await whenMapVisible(controller.signal);
      if (controller.signal.aborted) return;
      setLoading(true);
      setError("");
      const sdk = await loadGoogleMaps();
      await whenMapVisible(controller.signal);
      if (controller.signal.aborted) return;
      const [maps, marker] = await Promise.all([
        sdk.importLibrary("maps") as Promise<google.maps.MapsLibrary>,
        sdk.importLibrary("marker") as Promise<google.maps.MarkerLibrary>,
      ]);
      await whenMapVisible(controller.signal);
      if (controller.signal.aborted || !container.current) return;
      current = new maps.Map(container.current, {
        center: initial.current.center, zoom: initial.current.zoom, mapId: googleMapId,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
        zoomControl: true, cameraControl: false, gestureHandling: "cooperative",
      });
      setMap(current);
      setMarkers(marker);
      idle = sdk.event.addListenerOnce(current, "idle", () => {
        window.clearTimeout(timer);
        if (!controller.signal.aborted) setLoading(false);
      });
      timer = window.setTimeout(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setError("El mapa está tardando demasiado en cargar. Vuelve a abrirlo para reintentar.");
        }
      }, 20_000);
      observer = new ResizeObserver(() => { if (current) sdk.event.trigger(current, "resize"); });
      observer.observe(container.current);
    }
    void create().catch(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
        setError("No se pudo cargar Google Maps. Vuelve a abrirlo para reintentar.");
      }
    });
    return () => {
      controller.abort();
      unsubscribe();
      window.clearTimeout(timer);
      idle?.remove();
      observer?.disconnect();
      if (current) google.maps.event.clearInstanceListeners(current);
      element.replaceChildren();
      setMap(null);
      setMarkers(null);
    };
  }, [container, enabled]);

  return { map, markers, loading, error };
}
