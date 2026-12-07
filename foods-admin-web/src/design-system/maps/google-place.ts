import type { Coordinates, PlaceDetails } from "./map-provider";

/** Una elección devuelve juntos el texto y el punto que recibe el formulario. */
export async function resolveGooglePlace(prediction: google.maps.places.PlacePrediction): Promise<{
  address: string; coordinates: Coordinates; details: PlaceDetails;
}> {
  const place = prediction.toPlace();
  await place.fetchFields({ fields: ["location", "formattedAddress", "addressComponents"] });
  if (!place.location) throw new Error("La dirección no tiene coordenadas.");
  const component = (...types: string[]) => {
    for (const type of types) {
      const value = place.addressComponents?.find(part => part.types.includes(type))?.longText;
      if (value) return value;
    }
    return "";
  };
  return {
    address: place.formattedAddress || prediction.text.toString(),
    coordinates: place.location.toJSON(),
    details: {
      district: component("administrative_area_level_3", "sublocality_level_1", "sublocality", "locality"),
      city: component("administrative_area_level_1").replace(/^(Departamento de |Gobierno Regional de )/i, ""),
    },
  };
}
