'use client';

import 'maplibre-gl/dist/maplibre-gl.css';

import type { ListedFacility } from '@jorapha/domain';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { buttonClass } from '@/components/credentialing/buttonClass';

type Placed = ListedFacility & { lat: number; lng: number };

/**
 * Map of the facilities already listed (playbook Step 2.4). The list stays the main view: the map library is loaded
 * only when the person asks for it. Tiles come from OpenStreetMap, which sees the area shown (said before opening).
 * No position is put in the address bar.
 */
export function FacilityMap({ facilities }: { facilities: readonly ListedFacility[] }) {
  const t = useTranslations('directory.map');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const placed = facilities.filter(
    (f): f is Placed => typeof f.lat === 'number' && typeof f.lng === 'number',
  );

  useEffect(() => {
    if (!open || !container.current || placed.length === 0) return;
    let map: { remove: () => void } | null = null;
    let cancelled = false;
    void import('maplibre-gl')
      .then(({ default: maplibregl }) => {
        if (cancelled || !container.current) return;
        const created = new maplibregl.Map({
          container: container.current,
          style: {
            version: 8,
            sources: {
              osm: {
                type: 'raster',
                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                tileSize: 256,
                maxzoom: 19,
                attribution: '© OpenStreetMap contributors',
              },
            },
            layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
          },
          bounds: placed.reduce(
            (b, f) => b.extend([f.lng, f.lat]),
            new maplibregl.LngLatBounds(
              [placed[0]!.lng, placed[0]!.lat],
              [placed[0]!.lng, placed[0]!.lat],
            ),
          ),
          fitBoundsOptions: { padding: 48, maxZoom: 14 },
          attributionControl: { compact: false },
        });
        created.addControl(new maplibregl.NavigationControl({ showCompass: false }));
        for (const f of placed) {
          const marker = document.createElement('div');
          marker.className = 'h-4 w-4 rounded-full border-2 border-white bg-brand-600 shadow';
          marker.setAttribute('data-testid', 'map-marker');
          marker.setAttribute('aria-label', f.name);
          new maplibregl.Marker({ element: marker })
            .setLngLat([f.lng, f.lat])
            .setPopup(new maplibregl.Popup({ offset: 12 }).setText(f.name))
            .addTo(created);
        }
        map = created;
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      map?.remove();
    };
    // The facilities are fixed while the map is open: a new search closes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (placed.length === 0) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-600">{t('notice')}</p>
      <button type="button" className={buttonClass('secondary')} onClick={() => setOpen(!open)}>
        {open ? t('hide') : t('show')}
      </button>
      {failed ? <p className="text-ink-600">{t('failed')}</p> : null}
      {open && !failed ? (
        <div
          ref={container}
          className="h-80 w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card"
          data-testid="facility-map"
          role="region"
          aria-label={t('label')}
        />
      ) : null}
    </div>
  );
}
