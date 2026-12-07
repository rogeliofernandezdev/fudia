/** Integración del SDK aislada: una descarga por página, sin claves de servidor. */
type GoogleWindow = Window & {
  google?: typeof google;
  __foodsGoogleMapsReady?: () => void;
  gm_authFailure?: () => void;
};

let loading: Promise<typeof google.maps> | undefined;
let authenticationFailed = false;
const authListeners = new Set<() => void>();

export const googleMapId = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID ?? "";
const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
export const googleConfigured = Boolean(apiKey && googleMapId);

export function onGoogleAuthenticationFailure(listener: () => void) {
  authListeners.add(listener);
  if (authenticationFailed) listener();
  return () => { authListeners.delete(listener); };
}

export function loadGoogleMaps(): Promise<typeof google.maps> {
  if (!googleConfigured) return Promise.reject(new Error("Google Maps no está configurado."));
  if (authenticationFailed) return Promise.reject(new Error("No se pudo autorizar Google Maps."));
  if (loading) return loading;
  const browser = window as GoogleWindow;
  if (browser.google?.maps?.importLibrary) return Promise.resolve(browser.google.maps);
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const timer = window.setTimeout(() => fail(), 20_000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      delete browser.__foodsGoogleMapsReady;
      loading = undefined;
      reject(new Error("No se pudo cargar Google Maps."));
    }
    browser.gm_authFailure = () => {
      authenticationFailed = true;
      authListeners.forEach(listener => listener());
      fail();
    };
    browser.__foodsGoogleMapsReady = () => {
      window.clearTimeout(timer);
      delete browser.__foodsGoogleMapsReady;
      if (browser.google?.maps) resolve(browser.google.maps);
      else fail();
    };
    const params = new URLSearchParams({
      key: apiKey, v: "weekly", loading: "async", language: "es", region: "PE",
      callback: "__foodsGoogleMapsReady",
    });
    script.id = "foods-google-maps";
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.onerror = fail;
    script.nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? "";
    document.head.append(script);
  });
  return loading;
}

/** Aplaza E/S al volver a la pestaña; abortar no deja escuchas pendientes. */
export function whenMapVisible(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  if (document.visibilityState !== "hidden") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const clean = () => {
      document.removeEventListener("visibilitychange", visible);
      signal.removeEventListener("abort", abort);
    };
    const visible = () => { if (document.visibilityState !== "hidden") { clean(); resolve(); } };
    const abort = () => { clean(); reject(new DOMException("Aborted", "AbortError")); };
    document.addEventListener("visibilitychange", visible);
    signal.addEventListener("abort", abort, { once: true });
  });
}
