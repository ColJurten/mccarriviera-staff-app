import qrcode from 'qrcode-generator';
// Pure local encoding, also bundled for iOS. Never send this URI to a service.
export function enrollmentQr(uri: string) {
  if (!uri.startsWith('otpauth://totp/')) throw new Error('Invalid enrollment');
  const match = /[?&]secret=([A-Z2-7]+)(?:&|$)/i.exec(uri);
  if (!match) throw new Error('Invalid enrollment');
  const qr = qrcode(0, 'M');
  qr.addData(uri, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  return {
    key: match[1]!,
    rows: Array.from({ length: size + 8 }, (_, y) =>
      Array.from(
        { length: size + 8 },
        (_, x) =>
          x >= 4 &&
          y >= 4 &&
          x < size + 4 &&
          y < size + 4 &&
          qr.isDark(y - 4, x - 4),
      ),
    ),
  };
}
