import { lineString, point, nearestPointOnLine, length } from '@turf/turf';
import { config } from '../constants/config';
import type { LocationPoint } from '../types/trips';
export type Maneuver = { instruction: string; alongKm: number };
export function routeProgress(coordinates: number[][], position: number[], seconds: number | null) {
  const line = lineString(coordinates);
  const totalKm = length(line, { units: 'kilometers' });
  const snapped = nearestPointOnLine(line, point(position), { units: 'kilometers' });
  const alongKm = Math.max(0, Math.min(totalKm, snapped.properties.location ?? 0));
  const offRoute = (snapped.properties.dist ?? Infinity) * 1000 > 50;
  const remainingKm = Math.max(0, totalKm - alongKm);
  return { alongKm, remainingKm, offRoute, remainingSeconds: seconds !== null && totalKm > 0 ? seconds * remainingKm / totalKm : null };
}
// Never silently substitute another route for the selected convoy route.
export async function fetchMatchingManeuvers(points: LocationPoint[], coordinates: number[][], signal: AbortSignal): Promise<Maneuver[]> {
  if (points.length < 2 || !config.mapboxAccessToken) return [];
  const path = points.map(p => `${p.location.longitude},${p.location.latitude}`).join(';');
  const response = await fetch(`https://api.mapbox.com/directions/v5/mapbox/driving/${path}?geometries=geojson&overview=full&steps=true&alternatives=true&access_token=${encodeURIComponent(config.mapboxAccessToken)}`, { signal });
  if (!response.ok) return [];
  const data = await response.json();
  const match = (data.routes ?? []).find((r: any) => JSON.stringify(r.geometry?.coordinates) === JSON.stringify(coordinates));
  if (!match) return [];
  const line = lineString(coordinates);
  return match.legs.flatMap((leg: any) => leg.steps ?? []).flatMap((step: any) => {
    const m = step.maneuver;
    if (typeof m?.instruction !== 'string' || !Array.isArray(m.location)) return [];
    const snap = nearestPointOnLine(line, point(m.location), { units: 'kilometers' });
    return [{ instruction: m.instruction, alongKm: snap.properties.location ?? 0 }];
  }).sort((a: Maneuver,b: Maneuver) => a.alongKm-b.alongKm);
}
