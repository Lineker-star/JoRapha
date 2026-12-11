import { qrPath } from '@/lib/orders/qr';

/**
 * A QR code drawn as SVG on the server (no script, no network). It holds only the public verification address, never
 * the patient or the medicine.
 */
export function QrCode({ value, label, px = 160 }: { value: string; label: string; px?: number }) {
  const { size, d } = qrPath(value);
  const margin = 4;
  const box = size + margin * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      width={px}
      height={px}
      viewBox={`${String(-margin)} ${String(-margin)} ${String(box)} ${String(box)}`}
      shapeRendering="crispEdges"
      className="bg-white"
    >
      <rect x={-margin} y={-margin} width={box} height={box} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}
