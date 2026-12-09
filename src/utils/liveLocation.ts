
import { config } from '../constants/config';
import type {
  LiveLocation,
  LiveLocationPayload,
  LocationFreshness,
} from '../types/liveLocation';

/**
 * Raw location values from the device GPS.
 */
export interface RawLocationInput {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validate geographical coordinates.
 */
export function isValidCoordinate(
  latitude: number,
  longitude: number
): boolean {
  return (
    isFiniteNumber(latitude) &&
    isFiniteNumber(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Convert device speed from meters per second to km/h.
 */
export function normalizeSpeedKph(
  speed: number | null | undefined
): number | null {
  if (!isFiniteNumber(speed) || speed < 0) {
    return null;
  }

  return speed * 3.6;
}

/**
 * Normalize unavailable or invalid GPS headings.
 */
export function normalizeHeading(
  heading: number | null | undefined
): number | null {
  if (
    !isFiniteNumber(heading) ||
    heading < 0 ||
    heading >= 360
  ) {
    return null;
  }

  return heading;
}

/**
 * Normalize GPS accuracy in meters.
 */
export function normalizeAccuracy(
  accuracy: number | null | undefined
): number | null {
  if (!isFiniteNumber(accuracy) || accuracy < 0) {
    return null;
  }

  return accuracy;
}

/**
 * Determine whether a location meets our preferred accuracy.
 */
export function hasPreferredAccuracy(
  accuracy: number | null
): boolean {
  return (
    isFiniteNumber(accuracy) &&
    accuracy >= 0 &&
    accuracy <= config.locationPreferredAccuracyMeters
  );
}

/**
 * Convert a raw GPS reading into our location schema.
 *
 * receivedAt must be assigned by Firebase when publishing.
 */
export function createLiveLocationPayload(
  userId: string,
  location: RawLocationInput,
  sequenceNumber: number
): LiveLocationPayload | null {
  if (
    !userId ||
    !isValidCoordinate(
      location.latitude,
      location.longitude
    ) ||
    !Number.isSafeInteger(location.timestamp) ||
    location.timestamp <= 0 ||
    !Number.isSafeInteger(sequenceNumber) ||
    sequenceNumber < 0
  ) {
    return null;
  }

  return {
    userId,
    latitude: location.latitude,
    longitude: location.longitude,
    accuracyMeters: normalizeAccuracy(location.accuracy),
    speedKph: normalizeSpeedKph(location.speed),
    headingDegrees: normalizeHeading(location.heading),
    capturedAt: location.timestamp,
    sequenceNumber,
  };
}

/**
 * Calculate geographical distance using the Haversine formula.
 */
export function calculateLocationDistance(
  from: Pick<LiveLocation, 'latitude' | 'longitude'>,
  to: Pick<LiveLocation, 'latitude' | 'longitude'>
): number {
  if (
    !isValidCoordinate(from.latitude, from.longitude) ||
    !isValidCoordinate(to.latitude, to.longitude)
  ) {
    return Number.NaN;
  }

  const earthRadiusMeters = 6371000;
  const toRadians = (degrees: number) =>
    (degrees * Math.PI) / 180;

  const latitude1 = toRadians(from.latitude);
  const latitude2 = toRadians(to.latitude);

  const deltaLatitude = toRadians(
    to.latitude - from.latitude
  );

  const deltaLongitude = toRadians(
    to.longitude - from.longitude
  );

  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude1) *
      Math.cos(latitude2) *
      Math.sin(deltaLongitude / 2) ** 2;

  const clamped = Math.min(1, Math.max(0, a));

  return (
    2 *
    earthRadiusMeters *
    Math.atan2(
      Math.sqrt(clamped),
      Math.sqrt(1 - clamped)
    )
  );
}

/**
 * Decide whether a new GPS reading should be broadcast.
 *
 * Moving riders: minimum 3-second interval and 5m movement.
 * Stationary riders: 15-second heartbeat.
 */
export function shouldBroadcastLocation(
  previous: LiveLocationPayload | null,
  current: LiveLocationPayload
): boolean {
  if (!previous) {
    return true;
  }

  const elapsed =
    current.capturedAt - previous.capturedAt;

  if (elapsed < config.locationBroadcastIntervalMs) {
    return false;
  }

  if (elapsed >= config.locationStationaryHeartbeatMs) {
    return true;
  }

  const distance = calculateLocationDistance(
    previous,
    current
  );

  return (
    Number.isFinite(distance) &&
    distance >= config.locationThrottleMeters
  );
}

/**
 * Determine freshness using server-adjusted current time.
 * Consider both GPS capture time and server receipt time.
 */
export function getLocationFreshness(
  location: Pick<LiveLocation, 'receivedAt' | 'capturedAt'>,
  now: number
): LocationFreshness {
  if (
    !isFiniteNumber(location.receivedAt) ||
    !isFiniteNumber(location.capturedAt) ||
    !isFiniteNumber(now) ||
    location.receivedAt <= 0 ||
    location.capturedAt <= 0
  ) {
    return 'lastKnown';
  }

  const age = Math.max(
    0,
    now - location.receivedAt,
    now - location.capturedAt
  );

  if (age >= config.locationLastKnownThresholdMs) {
    return 'lastKnown';
  }

  if (age >= config.locationStaleThresholdMs) {
    return 'stale';
  }

  return 'live';
}
