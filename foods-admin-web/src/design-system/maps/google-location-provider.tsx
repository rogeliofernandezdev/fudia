"use client";

import "../styles/location-map.css";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../icons";
import { Button, Input, Status } from "../page-header";
import { readCssToken } from "../theme";
import { LOCATION_MAP_DEFAULT_ZOOM, LOCATION_MAP_ZOOM, type Coordinates, type LocationMapProps } from "./map-provider";
import { googleConfigured, loadGoogleMaps, whenMapVisible } from "./google-sdk";
import { useGoogleMap } from "./use-google-map";
import { resolveGooglePlace } from "./google-place";

const DEFAULT_CENTER = { lat: -12.046374, lng: -77.042793 };

export function GoogleLocationMap({
  latitude, longitude, address, onAddressChange, onChange, onPlaceChange, onResolvingChange,
  addressLabel = "Dirección del local", mapLabel = "Mapa para seleccionar la ubicación del local",
  hint = true, addressError,
}: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const marker = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const callback = useRef(onChange);
  const session = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const sequence = useRef(0);
  const selection = useRef<number | null>(null);
  const resolvingCallback = useRef(onResolvingChange);
  const typed = useRef(false);
  const [suggestions, setSuggestions] = useState<google.maps.places.PlacePrediction[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(-1);
  const [searchError, setSearchError] = useState("");
  const [searchRevision, setSearchRevision] = useState(0);
  const id = useId();
  const { map, markers, loading: mapLoading, error: mapError } = useGoogleMap(container,
    latitude != null && longitude != null ? { lat: latitude, lng: longitude } : DEFAULT_CENTER,
    latitude != null && longitude != null ? LOCATION_MAP_ZOOM : LOCATION_MAP_DEFAULT_ZOOM);

  useEffect(() => { callback.current = onChange; }, [onChange]);
  useEffect(() => { resolvingCallback.current = onResolvingChange; }, [onResolvingChange]);

  useEffect(() => {
    if (!map || !markers) return;
    map.setOptions({ restriction: { latLngBounds: { west: -81.5, east: -68.5, south: -18.5, north: 0.5 }, strictBounds: true } });
    const pin = new markers.PinElement({ background: readCssToken("--primary-600"), borderColor: readCssToken("--surface"), glyphColor: readCssToken("--surface") });
    const current = new markers.AdvancedMarkerElement({ map, position: map.getCenter(), content: pin, gmpDraggable: true, title: "Arrastra para confirmar la ubicación" });
    marker.current = current;
    const choose = (point: Coordinates) => {
      sequence.current += 1;
      selection.current = null;
      resolvingCallback.current?.(false);
      current.position = point;
      typed.current = false;
      setSearching(false);
      setOpen(false);
      setSuggestions([]);
      setSearchError("");
      callback.current(point);
    };
    const click = map.addListener("click", (event: google.maps.MapMouseEvent) => {
      if (event.latLng) choose(event.latLng.toJSON());
    });
    const drag = current.addListener("dragend", () => {
      const point = current.position;
      if (point) choose({ lat: point.lat, lng: point.lng });
    });
    return () => { click.remove(); drag.remove(); current.map = null; marker.current = null; };
  }, [map, markers]);

  useEffect(() => {
    if (latitude == null || longitude == null || !map || !marker.current) return;
    const point = { lat: latitude, lng: longitude };
    marker.current.position = point;
    // Las coordenadas pueden llegar después del SDK. Acercar también la cámara
    // sin deshacer un zoom más cercano que el usuario haya elegido.
    map.setCenter(point);
    map.setZoom(Math.max(map.getZoom() ?? LOCATION_MAP_ZOOM, LOCATION_MAP_ZOOM));
  }, [latitude, longitude, map, markers]);

  useEffect(() => {
    const input = address.trim();
    const request = ++sequence.current;
    if (!typed.current || input.length < 5 || !googleConfigured || mapError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      async function search() {
        await whenMapVisible(controller.signal);
        if (controller.signal.aborted || request !== sequence.current) return;
        const sdk = await loadGoogleMaps();
        await whenMapVisible(controller.signal);
        if (controller.signal.aborted || request !== sequence.current) return;
        const places = await sdk.importLibrary("places") as google.maps.PlacesLibrary;
        await whenMapVisible(controller.signal);
        if (controller.signal.aborted || request !== sequence.current) return;
        session.current ??= new places.AutocompleteSessionToken();
        const result = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input, sessionToken: session.current, language: "es", region: "pe", includedRegionCodes: ["pe"],
        });
        if (controller.signal.aborted || request !== sequence.current) return;
        setSuggestions(result.suggestions.flatMap(suggestion => suggestion.placePrediction ? [suggestion.placePrediction] : []));
        setSearchError("");
        setOpen(true);
      }
      void search().catch(() => {
        if (!controller.signal.aborted && request === sequence.current) setSearchError("No se pudieron buscar direcciones. Puedes señalar el punto en el mapa.");
      }).finally(() => {
        if (!controller.signal.aborted && request === sequence.current) setSearching(false);
      });
    }, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [address, mapError, searchRevision]);

  useEffect(() => () => {
    sequence.current += 1;
    if (selection.current != null) resolvingCallback.current?.(false);
  }, []);

  async function selectAddress(suggestion: google.maps.places.PlacePrediction) {
    const request = ++sequence.current;
    selection.current = request;
    resolvingCallback.current?.(true);
    typed.current = false;
    setOpen(false);
    setSuggestions([]);
    setSearching(true);
    try {
      if (document.visibilityState === "hidden") return;
      session.current = null;
      const chosen = await resolveGooglePlace(suggestion);
      if (request !== sequence.current || document.hidden) return;
      const point = chosen.coordinates;
      map?.setCenter(point);
      map?.setZoom(LOCATION_MAP_ZOOM);
      if (marker.current) marker.current.position = point;
      onAddressChange(chosen.address);
      onPlaceChange?.(chosen.details);
      onChange(point);
      setSearchError("");
    } catch {
      if (request === sequence.current) setSearchError("No se pudo localizar esa dirección. Puedes señalar el punto en el mapa.");
    } finally {
      if (request === sequence.current) setSearching(false);
      if (selection.current === request) { selection.current = null; resolvingCallback.current?.(false); }
    }
  }

  if (!googleConfigured) return <div className="location-map-setup" role="status"><div>
    <span className="location-map-setup-icon"><Icon name="mapPin" size={24} /></span>
    <p className="location-map-setup-title">Mapa pendiente de configuración</p>
    <p className="location-map-setup-desc">Configura la clave web y el ID de mapa de Google Maps.</p>
  </div></div>;

  const error = mapError || searchError;
  return <div className="location-map-wrapper">
    <label className="location-map-label" htmlFor={id}>{addressLabel}</label>
    <div className="location-map-search" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setOpen(false); typed.current = false;
        if (selection.current == null) { sequence.current += 1; setSearching(false); }
      }
    }}>
      <span className="location-map-search-icon"><Icon name="search" size={14} /></span>
      <Input id={id} value={address} onChange={event => {
        sequence.current += 1;
        selection.current = null;
        resolvingCallback.current?.(false);
        typed.current = true;
        setSuggestions([]);
        setActiveOption(-1);
        setSearching(event.target.value.trim().length >= 5 && !mapError);
        setOpen(false);
        onAddressChange(event.target.value);
      }} onFocus={() => { if (suggestions.length) setOpen(true); }}
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); setOpen(false); sequence.current += 1; setSearching(false); }
          if (open && suggestions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault(); setActiveOption(value => value < 0
              ? event.key === "ArrowDown" ? 0 : suggestions.length - 1
              : (value + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
          }
          if (open && activeOption >= 0 && event.key === "Enter") { event.preventDefault(); void selectAddress(suggestions[activeOption]); }
        }} placeholder="Escribe calle, número y distrito" autoComplete="off" role="combobox" aria-autocomplete="list"
        aria-expanded={open} aria-controls={open ? `${id}-options` : undefined} aria-activedescendant={open && activeOption >= 0 ? `${id}-${activeOption}` : undefined}
        aria-describedby={addressError ? `${id}-error` : undefined} aria-invalid={addressError ? true : undefined} className="location-map-input" />
      {searching && <span className="location-map-spinner" role="status" aria-label="Buscando dirección"><Icon name="refresh" size={14} /></span>}
      {searching && <div className="location-map-suggestions location-map-suggestions-loading" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => <div className="location-map-suggestion-skeleton" key={index}><i /><span><b /><small /></span></div>)}
      </div>}
      {open && !searching && <div className="location-map-suggestions">
        <div id={`${id}-options`} role="listbox" aria-label="Direcciones sugeridas">
          {suggestions.map((suggestion, index) => <button key={suggestion.placeId} id={`${id}-${index}`} type="button" role="option" aria-selected={activeOption === index}
            onMouseDown={event => event.preventDefault()} onClick={() => void selectAddress(suggestion)} className="location-map-suggestion">
            <span className="location-map-pin"><Icon name="mapPin" size={14} /></span>
            <span className="location-map-suggestion-text"><strong>{suggestion.mainText?.toString() ?? suggestion.text.toString()}</strong>
              {suggestion.secondaryText && <span>{suggestion.secondaryText.toString()}</span>}</span>
          </button>)}
        </div>
        {!suggestions.length && <p role="status" className="location-map-suggestions-footer">No se encontraron direcciones. Señala el punto en el mapa.</p>}
        <p className="location-map-suggestions-footer">Google Maps</p>
      </div>}
    </div>
    {addressError && <small id={`${id}-error`} className="field-error" role="alert">{addressError}</small>}
    <div className="location-map-canvas-shell"><div ref={container} className="location-map-canvas" aria-label={mapLabel} />
      {mapLoading && !mapError && <div className="location-map-canvas-skeleton" role="status" aria-label="Cargando mapa"><i /><i /><i /><span /></div>}
    </div>
    {hint && <div className="location-map-footer"><p>Selecciona una dirección y, si hace falta, ajusta el punto en el mapa.</p>
      {latitude != null && longitude != null && <Status tone="green">Ubicación definida</Status>}
    </div>}
    {error && <div role="alert" className="location-map-error"><p>{error}</p>{!mapError && <Button kind="secondary" icon="refresh" loading={searching} onClick={() => { typed.current = true; setSearching(address.trim().length >= 5); setSearchRevision(value => value + 1); }}>{searching ? "Buscando…" : "Reintentar búsqueda"}</Button>}</div>}
  </div>;
}
