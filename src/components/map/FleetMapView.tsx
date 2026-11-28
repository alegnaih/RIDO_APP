
import React, { useRef, useEffect, useState, forwardRef,useImperativeHandle,} from 'react';
import {StyleProp, StyleSheet, ViewStyle, View,} from 'react-native';
import MapboxGL from '@rnmapbox/maps';
import { useMapStore, MAP_STYLES } from '../../store/useMapStore';
import { MapStyleSelector } from './MapStyleSelector';

type Coordinates = [number, number];

export interface FleetMapViewRef {
  recenter: (coords: Coordinates) => void;
}

interface FleetMapViewProps {
  style?: StyleProp<ViewStyle>;
  currentCoords?: {
    latitude: number;
    longitude: number;
  } | null;
  permissionGranted?: boolean;
  onUserLocationUpdate?: (coords: Coordinates) => void;
}

const DEFAULT_COORDS: Coordinates = [127.9842, 19.5999];

export const FleetMapView = forwardRef<
  FleetMapViewRef,
  FleetMapViewProps
>(
  (
    {
      style,
      currentCoords = null,
      permissionGranted = false,
      onUserLocationUpdate,
    },
    ref
  ) => {
    const cameraRef = useRef<MapboxGL.Camera>(null);

    const [initialCoords, setInitialCoords] =
      useState<Coordinates>(DEFAULT_COORDS);

    const hasCenteredOnUser = useRef(false);

    const { styleIndex } = useMapStore();
    const currentStyle = MAP_STYLES[styleIndex];

    // Allow the parent Map screen to recenter the camera.
    useImperativeHandle(ref, () => ({
      recenter: (coords: Coordinates) => {
        cameraRef.current?.setCamera({
          centerCoordinate: coords,
          zoomLevel: 14,
          animationDuration: 1000,
          animationMode: 'flyTo',
        });
      },
    }));

    // Center on the user's location once it becomes available.
    // Do not request permissions here.
    useEffect(() => {
      if (!permissionGranted || !currentCoords) {
        return;
      }

      const coords: Coordinates = [
        currentCoords.longitude,
        currentCoords.latitude,
      ];

      if (!hasCenteredOnUser.current) {
        hasCenteredOnUser.current = true;

        setInitialCoords(coords);

        cameraRef.current?.setCamera({
          centerCoordinate: coords,
          zoomLevel: 14,
          animationDuration: 1000,
          animationMode: 'flyTo',
        });
      }
    }, [
      permissionGranted,
      currentCoords?.latitude,
      currentCoords?.longitude,
    ]);

    // Reset initial centering if permission is revoked.
    useEffect(() => {
      if (!permissionGranted) {
        hasCenteredOnUser.current = false;
      }
    }, [permissionGranted]);

    return (
      <View style={style}>
        <MapboxGL.MapView
          style={styles.map}
          styleURL={currentStyle.url}
          logoEnabled={false}
          attributionEnabled={false}
          scaleBarEnabled={false}
          zoomEnabled={true}
          scrollEnabled={true}
          pitchEnabled={true}
          rotateEnabled={true}
        >
          {permissionGranted && (
            <MapboxGL.UserLocation
              visible={true}
              showsUserHeadingIndicator={true}
              onUpdate={(location) => {
                if (!location?.coords) {
                  return;
                }

                onUserLocationUpdate?.([
                  location.coords.longitude,
                  location.coords.latitude,
                ]);
              }}
            />
          )}

          <MapboxGL.Camera
            ref={cameraRef}
            centerCoordinate={initialCoords}
            zoomLevel={14}
            animationMode="flyTo"
            animationDuration={600}
          />
        </MapboxGL.MapView>

        <MapStyleSelector
          style={{
            bottom: 220,
            right: 16,
          }}
        />
      </View>
    );
  }
);

FleetMapView.displayName = 'FleetMapView';

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
});
