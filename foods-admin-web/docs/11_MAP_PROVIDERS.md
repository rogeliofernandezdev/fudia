# Proveedores de mapas

`LocationMap` y `RouteMap` son la frontera pública, independiente del proveedor.
Los módulos importan esos componentes y los tipos neutros de `maps/map-provider.ts`;
nunca Google, Mapbox ni sus SDK. `maps/provider-components.tsx` es el único registro
de adaptadores y los carga con `next/dynamic`, sin SSR. Elegir un proveedor no carga
el SDK del otro. No hay fallback automático entre proveedores.

El selector abre a nivel de calles cuando tiene coordenadas (zoom 17); sin punto
guardado abre a nivel de barrio (zoom 16). Si las coordenadas llegan después de
cargar el mapa, ambos adaptadores centran y acercan la cámara al punto. Un zoom
más cercano elegido por el usuario se conserva y desplazar el mapa no lo reinicia.

## Selección

```dotenv
NEXT_PUBLIC_MAP_PROVIDER=google
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=CLAVE_WEB_RESTRINGIDA
NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=ID_DE_MAPA_JAVASCRIPT
```

Alternativa conservada:

```dotenv
NEXT_PUBLIC_MAP_PROVIDER=mapbox
NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN=TOKEN_PUBLICO_PK
MAPBOX_ACCESS_TOKEN=TOKEN_SOLO_SERVIDOR
```

Sin selección explícita se conserva Mapbox por compatibilidad. Cambiar cualquiera
de las variables `NEXT_PUBLIC_*` requiere reconstruir Next y la imagen Docker.
`.env.local` está ignorado y no se publica. Las credenciales de los ejemplos no
son valores reales. El token de servidor nunca se entrega al navegador.

## Google

Habilitar Maps JavaScript API, Places API (New) y Routes API en un proyecto con
cuenta de facturación activa (también sirve la prueba de Google Cloud). Crear
un Map ID de JavaScript, preferiblemente Vector. Restringir la clave de navegador
por esas APIs y por cada origen permitido, incluyendo `http://localhost:5175/*`
para el desarrollo local y el origen real de Cloud Run/dominio, terminado en `/*`.
Esta clave web es visible por diseño: no reutilizar una credencial de servidor.

- `google-sdk.ts`: una promesa compartida para cargar el SDK una sola vez,
  español y región Perú, error de red/autorización y tiempo de espera limitado.
- `use-google-map.ts`: ciclo de vida del mapa, imports paralelos de Maps/Marker,
  skeleton, errores, resize y limpieza de escuchas/observadores.
- `google-location-provider.tsx`: buscador propio con Places New, espera de
  400 ms, mínimo cinco caracteres, sesión de autocompletado, navegación por teclado,
  vacío y error explícitos. Al elegir una sugerencia se piden juntos `location`,
  `formattedAddress` y `addressComponents`, sin una segunda geocodificación.
- `google-route-provider.tsx`: Routes Library (`Route.computeRoutes`), campos
  mínimos (`path`), marcadores y movimiento del repartidor con movimiento reducido.

El SDK y las consultas esperan si la pestaña está oculta. Un resultado antiguo o
de un componente desmontado no reemplaza al actual. El seguimiento calcula solo
al cambiar origen/destino; actualizar o incorporar al repartidor no calcula otra
ruta. Las peticiones equivalentes comparten promesa y caché en memoria de cinco
minutos, limitada a 50 rutas, sin almacenamiento persistente. Si falla la ruta,
el aviso identifica explícitamente la línea recta de respaldo.

## Direcciones y persistencia

Elegir una sugerencia actualiza juntos la dirección y las coordenadas del
formulario mediante `onAddressChange` y `onChange`; `onPlaceChange` entrega el
distrito y departamento disponibles. Guardar utiliza ese mismo punto, que se
recupera centrado y cercano al reabrir. El usuario puede ajustarlo con clic o
arrastre, sin tener que hacer un segundo clic para confirmar una sugerencia.
Los selectores geográficos de Locales conservan el catálogo del backend.

`onResolvingChange` comunica la resolución de la selección. Locales, Clientes y
el alta de empresa bloquean Guardar/Continuar mientras termina; no se envían las
coordenadas anteriores por pulsar Guardar antes de que responda Places.
El desenfoque del buscador no cancela una selección en curso. Una selección
cancelada, obsoleta o de un componente desmontado no reemplaza el formulario.
Locales actualiza la dirección y el punto confirmados de su caché antes de cerrar
el formulario; el siguiente Editar toma sus valores de esa fila. La recarga del
listado sigue en segundo plano y no retrasa la confirmación de guardado.

No se almacena el payload completo de Places ni las predicciones. Las condiciones
de conservación y reutilización del contenido de Google difieren de la
geocodificación permanente de Mapbox: conservar esa distinción al ampliar la
persistencia o migrar datos de proveedor. Las rutas solo viven temporalmente en
la página.

## Despliegue

En el Environment de GitHub que despliega el frontend:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Variable | `NEXT_PUBLIC_MAP_PROVIDER` | `google` |
| Secret | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Clave web restringida |
| Variable | `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Map ID de JavaScript |

Los workflows GCP y AWS pasan estos valores al build. GCP valida los valores del
proveedor seleccionado antes de construir, no exige los del otro, excluye su
credencial pública del build y no monta el secreto de Mapbox al seleccionar Google.
No se necesita una clave Google de servidor ni habilitar Geocoding API para este
flujo. Activar Google deshabilita el BFF de geocodificación de Mapbox.

## Verificación

`npm run lint`, `npm run typecheck`, `npm test` y `npm run build`.
`tests/google-maps.test.mjs` comprueba carga concurrente única, recuperación de
red, autorización, pestaña oculta y deduplicación/reintento de rutas.
Infraestructura prueba la validación y el aislamiento de credenciales por proveedor.

Con el puerto 5175 libre, `node tests/helpers/maps-preview.mjs` muestra los
componentes públicos reales y ambos mapas con las variables locales, en una vista
aislada sin backend ni escrituras. Verificar a 390 px y escritorio, selección con
teclado, confirmación del pin, error/vacío, movimiento del repartidor y red: una
carga del SDK, búsqueda agrupada y ninguna ruta adicional al mover el repartidor.
Esta vista no certifica el flujo autenticado completo ni un teléfono físico.

Comprobación real del 2026-12-06, en Edge con los componentes públicos y
credenciales web locales, sin backend ni escrituras: mapa, Places y ruta
funcionales, sin errores de consola, cinco sugerencias y confirmación del punto
con teclado/clic. A 390 px no hubo desbordamiento y el zoom midió 44 × 44 px.
La red mostró una carga del SDK compartida por ambos mapas, una consulta de
autocompletado, una de detalles y una de ruta; mover tres veces al repartidor
mantuvo esa única ruta. No se cargó el adaptador ni se consultó a Mapbox.

Fuentes oficiales: [carga del SDK](https://developers.google.com/maps/documentation/javascript/load-maps-js-api),
[Places New](https://developers.google.com/maps/documentation/javascript/place-autocomplete-data),
[Routes Library](https://developers.google.com/maps/documentation/javascript/routes/get-a-route),
[políticas de Places](https://developers.google.com/maps/documentation/places/web-service/policies).
