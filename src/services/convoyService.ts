import { getFirebaseAuth } from '../api/firebase';

export interface CheckpointArrival { userId: string; method: 'gps' | 'manual'; arrivedAt: number }
export interface LeadershipRequest { requestedBy: string; requestedTo: string; status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'; requestedAt: number; expiresAt: number; respondedAt: number | null }
export interface ConvoyView { arrivals: { id: string; users: CheckpointArrival[] }[]; roster: string[]; request: LeadershipRequest | null }
const endpoint = 'https://asia-southeast1-rido-8cc3b.cloudfunctions.net/convoyAction';
export async function convoyAction<T>(tripId: string, action: 'view' | 'observe' | 'confirm' | 'request' | 'accept' | 'decline' | 'cancel', checkpointId?: string, targetId?: string, expectedRequestedAt?: number): Promise<T> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Sign in required');
  const token = await user.getIdToken();
  const response = await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ tripId, action, checkpointId, targetId, expectedRequestedAt }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Convoy request failed');
  return data as T;
}
