
/**
 * Latest location of a rider within an active convoy.
 *
 * All timestamps are represented as Unix epoch milliseconds.
 * Speed is measured in kilometers per hour.
 * Accuracy is measured in meters.
 */
export interface LiveLocation { //
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  speedKph: number | null;
  headingDegrees: number | null;
  capturedAt: number;
  receivedAt: number;
  sequenceNumber: number;
}

/**
 * Location payload before Firebase assigns receivedAt.
 */
export type LiveLocationPayload = Omit< 
  LiveLocation,
  'receivedAt'
>;

/**
 * Rider locations indexed by Firebase user ID.
 */
export type LiveLocationMap = Record<string, LiveLocation>; 

/**
 * Location freshness is derived locally rather than
 * stored as a separate database field.
 */
export type LocationFreshness =
  | 'live'
  | 'stale'
  | 'lastKnown';

/**
 * Connection presence is independent of GPS freshness.
 */
export interface RiderPresence {
  online: boolean;
  sharing?: boolean; // false = explicit stop; absent = legacy record
  updatedAt: number;
}

export type RiderPresenceMap = Record<string, RiderPresence>;

/**
 * Backend-managed convoy membership authorization.
 */
export interface LiveTripMemberAccess {
  role: 'leader' | 'member' ;
  status: 'active' | 'left';
}

/**
 * Backend-managed authorization mirror.
 * Ordinary clients must not modify this structure.
 */
export interface LiveTripAccess {
  status: 'planned' | 'active' | 'completed' | 'cancelled';
  leaderId: string;
  expiresAt: number;
  sourceReadAt: number;
  members: Record<string, LiveTripMemberAccess>;
}

/**
 * Local tracking service state.
 * Not persisted as a database record.
 */
export type ConvoyTrackingStatus =
  | 'idle'
  | 'requestingPermission'
  | 'connecting'
  | 'tracking'
  | 'paused'
  | 'stopped'
  | 'error';
