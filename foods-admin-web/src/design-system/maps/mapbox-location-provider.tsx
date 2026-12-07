"use client";

import "mapbox-gl/dist/mapbox-gl.css";
import "../styles/location-map.css";
import { useEffect, useRef, useState } from "react";
import type { Map as MapboxMap, Marker as MapboxMarker } from "mapbox-gl";
import { readCssToken } from "@/design-system/theme";
import { Icon } from "@/design-system/icons";
import { Input } from "@/design-system/page-header";
import { LOCATION_MAP_DEFAULT_ZOOM, LOCATION_MAP_ZOOM, type Coordinates, type LocationMapProps, type PlaceDetails } from "./map-provider";

type Suggestion = { mapbox_id: string; name: string; place_formatted?: string };
type SearchFeature = {
  geometry: { coordinates: [number, number] };
  properties?: {
    full_address?: string; name?: string; place_formatted?: string;
    context?: Partial<Record<"locality" | "place" | "region", { name?: string }>>;
  };
};

/** En Perú Mapbox informa el distrito como place (o locality) y el departamento como region. */
function placeDetails(feature: SearchFeature): PlaceDetails {
  const context = feature.properties?.context ?? {};
  const region = context.region?.name?.replace(/^(departamento|provincia constitucional) del? /i, "") ?? "";
  return { district: context.locality?.name ?? context.place?.name ?? "", city: region };
}

const DEFAULT_CENTER: [number, number] = [-77.042793, -12.046374];
const PERU_BOUNDS: [[number, number], [number, number]] = [
  [-81.5, -18.5],
  [-68.5, 0.5],
];
const PERU_SEARCH_BBOX = "-81.5,-18.5,-68.5,0.5";

function createSessionToken() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export function MapboxLocationMap({
  latitude, longitude, address, onAddressChange, onChange, onPlaceChange, onResolvingChange,
  addressLabel = "Dirección del local", mapLabel = "Mapa para seleccionar la ubicación del local", hint = true, addressError,
}: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const marker = useRef<MapboxMarker | null>(null);
  const sessionToken = useRef("");
  const searchSequence = useRef(0);
  const suppressNextSearch = useRef(false);
  const searchTriggeredByTyping = useRef(false);
  const callbacks = useRef({ onChange, onResolvingChange });
  const selectionRequest = useRef(0);
  const initialPosition = useRef<[number, number]>(
    longitude != null && latitude != null ? [longitude, latitude] : DEFAULT_CENTER,
  );
  const initialZoom = useRef(latitude != null && longitude != null ? LOCATION_MAP_ZOOM : LOCATION_MAP_DEFAULT_ZOOM);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [mapLoading, setMapLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";

  useEffect(() => {
    sessionToken.current = createSessionToken();
  }, []);

  useEffect(() => {
    callbacks.current = { onChange, onResolvingChange };
  }, [onChange, onResolvingChange]);

  useEffect(() => () => {
    selectionRequest.current += 1;
    callbacks.current.onResolvingChange?.(false);
  }, []);

  useEffect(() => {
    if (!token || !container.current) return;
    let active = true;
    let localMap: MapboxMap | null = null;
    let localMarker: MapboxMarker | null = null;
    let resizeObserver: ResizeObserver | null = null;
    setMapLoading(true);
    void import("mapbox-gl").then(({ default: mapboxgl }) => {
      if (!active || !container.current) return;
      mapboxgl.accessToken = token;
      const initial = initialPosition.current;
      localMap = new mapboxgl.Map({
        container: container.current,
        style: "mapbox://styles/mapbox/streets-v12",
        center: initial,
        zoom: initialZoom.current,
        maxBounds: PERU_BOUNDS,
        attributionControl: true,
      });
      localMap.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      localMap.once("load", () => { if (active) setMapLoading(false); });
      localMarker = new mapboxgl.Marker({ color: readCssToken("--primary-600"), draggable: true })
        .setLngLat(initial)
        .addTo(localMap);
      localMarker.on("dragend", () => {
        const point = localMarker!.getLngLat();
        callbacks.current.onChange({ lat: point.lat, lng: point.lng });
      });
      localMap.on("click", (event) => {
        localMarker!.setLngLat(event.lngLat);
        callbacks.current.onChange({ lat: event.lngLat.lat, lng: event.lngLat.lng });
      });
      // El contenedor puede crecer después (errores del formulario, paneles); Mapbox solo escucha la ventana.
      resizeObserver = new ResizeObserver(() => localMap?.resize());
      resizeObserver.observe(container.current);
      map.current = localMap;
      marker.current = localMarker;
    }).catch(() => { setMapLoading(false); setError("No se pudo cargar Mapbox."); });
    return () => {
      active = false;
      resizeObserver?.disconnect();
      localMarker?.remove();
      localMap?.remove();
      marker.current = null;
      map.current = null;
    };
  }, [token]);

  useEffect(() => {
    if (latitude == null || longitude == null) return;
    initialPosition.current = [longitude, latitude];
    initialZoom.current = LOCATION_MAP_ZOOM;
    if (!map.current || !marker.current) return;
    marker.current.setLngLat([longitude, latitude]);
    map.current.jumpTo({ center: [longitude, latitude], zoom: Math.max(map.current.getZoom(), LOCATION_MAP_ZOOM) });
  }, [latitude, longitude]);

  useEffect(() => {
    const query = address.trim();
    if (suppressNextSearch.current) {
      suppressNextSearch.current = false;
      searchTriggeredByTyping.current = false;
      searchSequence.current += 1;
      setSuggestions([]);
      setOpen(false);
      setSearching(false);
      setSuggesting(false);
      return;
    }
    if (!searchTriggeredByTyping.current) {
      setSuggestions([]);
      setOpen(false);
      setSearching(false);
      setSuggesting(false);
      return;
    }
    if (!token || query.length < 5 || !sessionToken.current) {
      setSuggestions([]);
      setOpen(false);
      setSearching(false);
      setSuggesting(false);
      return;
    }
    const sequence = ++searchSequence.current;
    const controller = new AbortController();
    setSearching(true);
    setSuggesting(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: query,
          access_token: token,
          session_token: sessionToken.current,
          country: "PE",
          language: "es",
          bbox: PERU_SEARCH_BBOX,
          limit: "6",
        });
        const response = await fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?${params}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json() as { suggestions?: Suggestion[] };
        if (sequence !== searchSequence.current) return;
        setSuggestions(result.suggestions ?? []);
        setOpen(true);
        setError("");
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (sequence === searchSequence.current) setError("No se pudieron consultar direcciones en Mapbox.");
      } finally {
        if (sequence === searchSequence.current) { setSearching(false); setSuggesting(false); }
      }
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [address, token]);

  async function selectAddress(suggestion: Suggestion) {
    const selection = ++selectionRequest.current;
    onResolvingChange?.(true);
    searchSequence.current += 1;
    searchTriggeredByTyping.current = false;
    setSuggestions([]);
    setOpen(false);
    setSuggesting(false);
    setSearching(true);
    try {
      const retrieveParams = new URLSearchParams({
        access_token: token,
        session_token: sessionToken.current,
      });
      const retrieveResponse = await fetch(
        `https://api.mapbox.com/search/searchbox/v1/retrieve/${encodeURIComponent(suggestion.mapbox_id)}?${retrieveParams}`,
      );
      if (!retrieveResponse.ok) throw new Error();
      const retrieve = await retrieveResponse.json() as { features?: SearchFeature[] };
      const feature = retrieve.features?.[0];
      if (!feature) throw new Error();
      const selectedAddress = feature.properties?.full_address
        ?? [suggestion.name, suggestion.place_formatted].filter(Boolean).join(", ");
      const [temporaryLongitude, temporaryLatitude] = feature.geometry.coordinates;

      suppressNextSearch.current = true;
      onAddressChange(selectedAddress);
      onPlaceChange?.(placeDetails(feature));
      map.current?.flyTo({
        center: [temporaryLongitude, temporaryLatitude],
        zoom: LOCATION_MAP_ZOOM,
        essential: true,
      });
      marker.current?.setLngLat([temporaryLongitude, temporaryLatitude]);
      setSearching(false);

      const permanentResponse = await fetch("/api/maps/mapbox/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: selectedAddress }),
      });
      if (!permanentResponse.ok) throw new Error();
      const permanent = await permanentResponse.json() as {
        address: string; latitude: number; longitude: number;
      };
      const position: Coordinates = { lat: permanent.latitude, lng: permanent.longitude };
      if (permanent.address && permanent.address !== selectedAddress) {
        suppressNextSearch.current = true;
        onAddressChange(permanent.address);
      }
      onChange(position);
      const coordinateChanged = Math.abs(position.lat - temporaryLatitude) > 0.00001
        || Math.abs(position.lng - temporaryLongitude) > 0.00001;
      if (coordinateChanged) {
        map.current?.flyTo({ center: [position.lng, position.lat], zoom: LOCATION_MAP_ZOOM, essential: true });
        marker.current?.setLngLat([position.lng, position.lat]);
      }
      setError("");
      sessionToken.current = createSessionToken();
    } catch {
      setError("No se pudo confirmar permanentemente esta dirección.");
    } finally {
      setSearching(false);
      if (selection === selectionRequest.current) callbacks.current.onResolvingChange?.(false);
    }
  }

  if (!token) return <MapSetupMessage />;

  return <div className="location-map-wrapper">
    <label className="location-map-label">
      {addressLabel}
      <span className="location-map-search">
        <span className="location-map-search-icon"><Icon name="search" size={14}/></span>
        <Input value={address} onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
          searchTriggeredByTyping.current = true;
          onAddressChange(event.target.value);
        }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          placeholder="Escribe calle, número y distrito" autoComplete="off" role="combobox"
          aria-autocomplete="list" aria-expanded={open} aria-invalid={addressError ? true : undefined} className="location-map-input" />
        {searching && <span className="location-map-spinner"><Icon name="refresh" size={14}/></span>}
        {suggesting && <div className="location-map-suggestions location-map-suggestions-loading" aria-label="Buscando direcciones">
          {Array.from({length:3},(_,index)=><div className="location-map-suggestion-skeleton" key={index}><i/><span><b/><small/></span></div>)}
        </div>}
        {open && suggestions.length > 0 && !searching && <div role="listbox" className="location-map-suggestions">
          {suggestions.map((suggestion) => <button key={suggestion.mapbox_id} type="button"
            role="option" aria-selected="false" onMouseDown={(event) => event.preventDefault()}
            onClick={() => void selectAddress(suggestion)}
            className="location-map-suggestion">
            <span className="location-map-pin"><Icon name="grid" size={14}/></span>
            <span className="location-map-suggestion-text"><strong>{suggestion.name}</strong>
              {suggestion.place_formatted && <span>{suggestion.place_formatted}</span>}
            </span>
          </button>)}
          <p className="location-map-suggestions-footer">Resultados de Mapbox</p>
        </div>}
      </span>
    </label>
    {addressError && <small className="field-error" role="alert">{addressError}</small>}
    <div className="location-map-canvas-shell">
      <div ref={container} className="location-map-canvas" aria-label={mapLabel} />
      {mapLoading&&<div className="location-map-canvas-skeleton" role="status" aria-label="Cargando mapa"><i/><i/><i/><span/></div>}
    </div>
    {hint && <div className="location-map-footer">
      <p>Selecciona una sugerencia y, si hace falta, ajusta el punto en el mapa.</p>
      {latitude != null && longitude != null && <span className="location-map-badge">Ubicación definida</span>}
    </div>}
    {error && <p role="alert" className="location-map-error">{error}</p>}
  </div>;
}

function MapSetupMessage() {
  return <div className="location-map-setup">
    <div><span className="location-map-setup-icon"><Icon name="grid" size={24}/></span>
      <p className="location-map-setup-title">Mapa listo para configurar</p>
      <p className="location-map-setup-desc">Configura el token público de Mapbox.</p>
    </div>
  </div>;
}
