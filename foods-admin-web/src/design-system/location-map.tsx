"use client";

import { getMapProvider, type LocationMapProps } from "./maps/map-provider";
import { mapProviders } from "./maps/provider-components";

export type { Coordinates, PlaceDetails } from "./maps/map-provider";

export function LocationMap(props: LocationMapProps) {
  const Provider = mapProviders[getMapProvider()].Location;
  return <Provider {...props} />;
}
