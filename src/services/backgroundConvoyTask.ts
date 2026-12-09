import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
export const CONVOY_TASK = 'rido-active-convoy-location';
let receiver: ((p: Location.LocationObject) => void) | undefined;
let queue = Promise.resolve();
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(CONVOY_TASK, async ({ data, error }) => {
  if (error) return;
  if (!receiver) { await Location.stopLocationUpdatesAsync(CONVOY_TASK).catch(() => {}); return; }
  const latest = data?.locations?.[data.locations.length - 1];
  if (latest) receiver(latest);
});
export function setConvoyReceiver(fn?: (p: Location.LocationObject) => void) { receiver = fn; }
export function configureBackgroundTracking(enable: boolean) {
  const operation = queue.catch(() => {}).then(async () => {
    if (await Location.hasStartedLocationUpdatesAsync(CONVOY_TASK)) await Location.stopLocationUpdatesAsync(CONVOY_TASK);
    if (enable && receiver) await Location.startLocationUpdatesAsync(CONVOY_TASK, {
      accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 0,
      foregroundService: { notificationTitle: 'RIDO convoy tracking', notificationBody: 'Your location is being shared with your active convoy.', killServiceOnDestroy: true },
    });
  });
  queue = operation.catch(() => {});
  return operation;
}
