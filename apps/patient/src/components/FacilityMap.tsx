import type * as MapLibreModule from '@maplibre/maplibre-react-native';
import { Component, type ComponentType, type ReactNode, useMemo, useRef, useState } from 'react';
import Constants from 'expo-constants';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import {
  boundsOf,
  FACILITY_LAYER,
  OSM_TILE_HOST,
  tileUserAgent,
  facilityMapStyle,
  type MapPlace,
  placedFacilities,
  type PlacedFacility,
  tappedPlace,
} from '../lib/facilityMap';
import { Message, SecondaryButton } from './ui';

type MapLibre = typeof MapLibreModule;

/** Loaded once, when the person first opens a map: the list screen never pays for it. */
let loading: Promise<MapLibre> | null = null;
function loadMapLibre(): Promise<MapLibre> {
  loading ??= import('@maplibre/maplibre-react-native')
    .then((m) => {
      // OpenStreetMap's tile policy asks apps to name themselves; no person or device detail is in it.
      m.TransformRequestManager.addHeader({
        id: 'jorapha-user-agent',
        name: 'User-Agent',
        value: tileUserAgent(Constants.expoConfig?.version),
        match: OSM_TILE_HOST,
      });
      return m;
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/**
 * A native map view that is missing or broken (a build without the plugin, a linking fault) throws while drawing:
 * the map then says it failed, and the directory screen and its list stay usable.
 */
class MapBoundary extends Component<
  { onFailed: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onFailed();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The places in the current results on a map, opened on demand (Step 2.4, plan C3). Tiles come from OpenStreetMap,
 * which sees the area shown (said before opening); without a network it shows nothing more than the list. The
 * person's own position is not drawn. Tapping a dot names the place; its details stay in the list.
 */
export function FacilityMap({ facilities }: { facilities: readonly MapPlace[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [lib, setLib] = useState<MapLibre | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<PlacedFacility | null>(null);
  const places = placedFacilities(facilities);
  // The dots follow the list: a place removed by an update disappears from the map too. A new search closes the map
  // (the parent gives it a new key); the view stays where the person left it.
  const current = selected ? (places.find((p) => p.id === selected.id) ?? null) : null;
  if (places.length === 0) return null;

  function toggle() {
    if (open) {
      setOpen(false);
      setSelected(null);
      return;
    }
    setFailed(false);
    setOpen(true);
    if (!lib)
      loadMapLibre().then(
        (m) => setLib(m),
        () => setFailed(true),
      );
  }

  return (
    <View className="gap-3">
      <Text className="text-sm text-ink-600">{t('directory.map.mobileNotice')}</Text>
      <SecondaryButton
        label={t(open ? 'directory.map.hide' : 'directory.map.show')}
        onPress={toggle}
      />
      {open && failed ? <Message tone="error">{t('directory.map.failed')}</Message> : null}
      {open && !failed && lib ? (
        <MapBoundary onFailed={() => setFailed(true)}>
          <MapView
            lib={lib}
            places={places}
            label={t('directory.map.label')}
            onFailed={() => setFailed(true)}
            onSelect={setSelected}
          >
            <Text className="text-sm text-ink-600">{t('directory.map.tap')}</Text>
            {current ? (
              <Text
                accessibilityLiveRegion="polite"
                className="text-base font-semibold text-brand-950"
              >
                {current.name}
              </Text>
            ) : null}
          </MapView>
        </MapBoundary>
      ) : null}
    </View>
  );
}

function MapView({
  lib,
  places,
  label,
  onFailed,
  onSelect,
  children,
}: {
  lib: MapLibre;
  places: PlacedFacility[];
  label: string;
  onFailed: () => void;
  onSelect: (place: PlacedFacility | null) => void;
  children: ReactNode;
}) {
  const { Map, Camera } = lib;
  const ref = useRef<MapLibreModule.MapRef | null>(null);
  // Built again only when the places change, not on every render (a new style reloads the map).
  const placesKey = places.map((p) => `${p.id}:${p.lat}:${p.lng}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mapStyle = useMemo(() => facilityMapStyle(places), [placesKey]);
  // The first view only: later changes to the places keep the view where the person left it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bounds = useMemo(() => boundsOf(places), []);
  const MapComponent = Map as ComponentType<MapLibreModule.MapProps>;
  return (
    <View className="gap-2">
      <View
        accessible
        accessibilityLabel={label}
        className="h-80 w-full overflow-hidden rounded-2xl border border-brand-200 bg-white"
      >
        <MapComponent
          ref={ref}
          style={{ flex: 1 }}
          mapStyle={mapStyle}
          attribution
          attributionPosition={{ bottom: 8, right: 8 }}
          logo={false}
          compass={false}
          touchRotate={false}
          touchPitch={false}
          onDidFailLoadingMap={onFailed}
          onPress={(event) => {
            const { point } = event.nativeEvent;
            const [x, y] = point;
            void ref.current
              ?.queryRenderedFeatures(
                [
                  [x - 16, y - 16],
                  [x + 16, y + 16],
                ],
                {
                  layers: [FACILITY_LAYER],
                },
              )
              .then((features) => onSelect(tappedPlace(places, features)))
              .catch(() => onSelect(null));
          }}
        >
          {bounds ? (
            <Camera
              initialViewState={{
                bounds,
                padding: { top: 40, right: 40, bottom: 40, left: 40 },
              }}
              maxZoom={17}
            />
          ) : null}
        </MapComponent>
      </View>
      {children}
    </View>
  );
}
