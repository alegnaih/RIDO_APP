// src/services/directionService.ts
import { config } from '../constants/config';
import { LocationPoint } from '../types/trips';

export interface RouteData {
  geometry: any; // GeoJSON LineString
  legDistances: string[]; // e.g., ["5.1km", "3.6km"]
  legDurations: number[]; 
  totalDistance: string;
  totalDuration: number; // in seconds
}

export async function getAlternativeDirections(points: LocationPoint[]): Promise<RouteData[]> {
  if (points.length < 2) return [];

  // Format coordinates as "lng,lat;lng,lat;..."
  const coordsString = points
    .map((p) => `${p.location.longitude},${p.location.latitude}`)
    .join(';');

  // Mapbox driving is NOT motorcycle-specific; road access must be checked separately.
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordsString}?geometries=geojson&overview=full&alternatives=true&access_token=${config.mapboxAccessToken}`;

  try {
    let response = await fetch(url);
    let data = await response.json();
    // Mapbox alternatives are not supported for every multi-waypoint request.
    // Retry with the normal directions request so stopover trips still work.
    if ((!response.ok || data.code !== 'Ok') && points.length > 2) {
      response = await fetch(url.replace('alternatives=true', 'alternatives=false'));
      data = await response.json();
    }

    if (!response.ok || data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
      throw new Error(data.message || 'Mapbox could not generate a driving route.');
    }

    return data.routes.map((route: any) => ({
      geometry: { type: 'Feature', properties: {}, geometry: route.geometry },
      legDistances: route.legs.map((leg: any) => `${(leg.distance / 1000).toFixed(1)}km`),
      legDurations: route.legs.map((leg: any) => leg.duration),
      totalDistance: `${(route.distance / 1000).toFixed(1)}km`,
      totalDuration: route.duration,
    }));
  } catch (error) {
    console.error('Error fetching directions:', error);
    throw error;
  }
}
// Compatibility with callers that still require a single route.
export async function getDirections(points: LocationPoint[]): Promise<RouteData | null> {
  const routes = await getAlternativeDirections(points);
  return routes[0] ?? null;
}
