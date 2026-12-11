import qrcode from 'qrcode-generator';

/** Runtime methods of qrcode-generator 2.0.4 that its type declarations leave out. */
interface QrMatrix {
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}

/** The dark modules of a QR code as one SVG path ("M x y h1 v1 h-1 z" per module), error correction M. */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const matrix = qr as unknown as QrMatrix;
  const size = matrix.getModuleCount();
  let d = '';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix.isDark(r, c)) d += `M${String(c)} ${String(r)}h1v1h-1z`;
    }
  }
  return { size, d };
}
