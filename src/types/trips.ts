// src/types/trips.ts
import type { Timestamp } from '@react-native-firebase/firestore';

export interface GeoPoint { latitude: number; longitude: number }
export interface LocationPoint { name: string; address?: string; location: GeoPoint; isFromSearch?: boolean }
export interface Stopover extends LocationPoint { id: string; order: number }
export type TripMemberRole = 'leader' | 'sweeper' | 'member';
export type TripMemberStatus = 'active' | 'left';
export interface TripMember {
  userId: string;
  role: TripMemberRole;
  status: TripMemberStatus;
  joinedAt: Timestamp;
  leftAt?: Timestamp;
  rejoinedAt?: Timestamp;
}
export interface Trip {
  id: string;
  shareCode: string;
  title: string;
  description?: string;
  createdBy: string;
  leaderId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  status: 'planned' | 'active' | 'completed' | 'cancelled';
  scheduledAt: Timestamp | null;
  startTime?: string;
  meetingPoint: LocationPoint;
  startPoint: LocationPoint;
  endPoint: LocationPoint;
  stopovers: Stopover[];
  memberCount: number;
  maxMembers: number;
  isPublic: boolean;
  inviteLink?: string;
  strayThreshold?: number;
  totalDistance?: string;
  routeGeometry?: any;
  routeLegDistances?: string[];
  routeLegDurations?: number[];
  startedAt?: Timestamp;
  endedAt?: Timestamp;
  cancelledBy?: string;
  cancelledAt?: Timestamp;
}
