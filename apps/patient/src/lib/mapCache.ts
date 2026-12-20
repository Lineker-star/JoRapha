/**
 * MapLibre keeps the map tiles it downloaded in its own cache on the phone. They hold no health data, but they show
 * which areas were looked at, so they are cleared at sign-out with the other copies (review of #118). The library is
 * loaded only for this: the cache outlives app restarts, so it is cleared even if no map was opened since.
 */
export function clearMapCache(): Promise<void> {
  return import('@maplibre/maplibre-react-native')
    .then((m) => m.OfflineManager.clearAmbientCache())
    .catch(() => undefined); // best effort: a build without the map has nothing to clear
}
