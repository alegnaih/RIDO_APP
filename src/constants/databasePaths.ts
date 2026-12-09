
/**
 * Centralized Realtime Database paths for convoy tracking.
 */

function validateKey(value: string): string {
  if (
    !value ||
    /[.#$\[\]\/\x00-\x1F\x7F]/.test(value)
  ) {
    throw new Error('Invalid Realtime Database key.');
  }

  return value;
}

export const databasePaths = {
  liveTrips: 'liveTrips',

  liveTrip: (tripId: string) =>
    `liveTrips/${validateKey(tripId)}`,

  locations: (tripId: string) =>
    `liveTrips/${validateKey(tripId)}/locations`,

  riderLocation: (tripId: string, userId: string) =>
    `liveTrips/${validateKey(tripId)}/locations/${validateKey(userId)}`,

  presence: (tripId: string) =>
    `liveTrips/${validateKey(tripId)}/presence`,

  riderPresence: (tripId: string, userId: string) =>
    `liveTrips/${validateKey(tripId)}/presence/${validateKey(userId)}`,

  tripAccessRoot: 'tripAccess',

  tripAccess: (tripId: string) =>
    `tripAccess/${validateKey(tripId)}`,

  tripMembersAccess: (tripId: string) =>
    `tripAccess/${validateKey(tripId)}/members`,

  tripMemberAccess: (tripId: string, userId: string) =>
    `tripAccess/${validateKey(tripId)}/members/${validateKey(userId)}`,

  // Firebase-managed connection information
  connectionStatus: '.info/connected',
  serverTimeOffset: '.info/serverTimeOffset',
} as const;
