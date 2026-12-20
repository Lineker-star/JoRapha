import devices from './apple-startup-images.json';

/**
 * Startup images shown by iPhones while the home-screen web app opens (iOS ignores the manifest's splash). One
 * portrait image per screen size in apple-startup-images.json; the PNGs come from scripts/ios-startup-images.mjs.
 */
export function appleStartupImages(): { url: string; media: string }[] {
  return devices.map(({ w, h, r }) => ({
    url: `/splash/iphone-${w * r}x${h * r}.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
  }));
}
