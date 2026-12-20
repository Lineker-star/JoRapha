import type * as MapLibreModule from '@maplibre/maplibre-react-native';
import { type ComponentType, type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import {
  boundsOf,
  FACILITY_LAYER,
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
  loading ??= import('@maplibre/maplibre-react-native').catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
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
  // The places shown when the map was opened: a new search closes it (the parent gives it a new key).
  const [shown, setShown] = useState<PlacedFacility[]>([]);
  if (places.length === 0) return null;

  function toggle() {
    if (open) {
      setOpen(false);
      setSelected(null);
      return;
    }
    setShown(places);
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
        <MapView
          lib={lib}
          places={shown}
          label={t('directory.map.label')}
          onFailed={() => setFailed(true)}
          onSelect={setSelected}
        >
          <Text className="text-sm text-ink-600">{t('directory.map.tap')}</Text>
          {selected ? (
            <Text
              accessibilityLiveRegion="polite"
              className="text-base font-semibold text-brand-950"
            >
              {selected.name}
            </Text>
          ) : null}
        </MapView>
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
  const bounds = boundsOf(places);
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
          mapStyle={facilityMapStyle(places)}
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
