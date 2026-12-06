import { expect, test } from 'vitest';
import jsQR from 'jsqr';
import { enrollmentQr } from '../src/auth/qr';
test('local QR round-trips the synthetic authenticator URI with a quiet zone', () => {
  const uri =
    'otpauth://totp/McCar%20Riviera:synthetic%40example.invalid?secret=JBSWY3DPEHPK3PXP&issuer=McCar%20Riviera';
  const { rows, key } = enrollmentQr(uri);
  const width = rows.length * 4;
  const pixels = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const color = rows[Math.floor(y / 4)]![Math.floor(x / 4)] ? 0 : 255;
      pixels.set([color, color, color, 255], offset);
    }
  expect(jsQR(pixels, width, width)?.data === uri).toBe(true);
  expect(key === 'JBSWY3DPEHPK3PXP').toBe(true);
  expect(
    rows
      .slice(0, 4)
      .flat()
      .every((value) => !value),
  ).toBe(true);
});
