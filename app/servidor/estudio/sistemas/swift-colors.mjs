// porta de apps/daemon/src/design-systems/swift-colors.ts:16
export function evalSwiftNumber(expr) {
  const parts = String(expr).split('/');
  if (parts.length > 2) return null;

  const values = parts.map((part) => {
    const token = part.trim();
    if (/^0x[0-9a-f]+$/i.test(token)) return Number.parseInt(token, 16);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
      return Number.parseFloat(token);
    }
    return Number.NaN;
  });

  if (values.some(Number.isNaN)) return null;
  if (values.length === 1) return values[0];
  if (values[1] === 0) return null;
  return values[0] / values[1];
}

// porta de apps/daemon/src/design-systems/swift-colors.ts:44
export function rgbUnitToHex(red, green, blue) {
  return `#${[red, green, blue].map(byteHex).join('')}`;
}

// porta de apps/daemon/src/design-systems/swift-colors.ts:49
export function hsbToHex(hue, saturation, brightness) {
  const h = ((hue % 1) + 1) % 1;
  const s = clamp(saturation);
  const v = clamp(brightness);
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const channels = [
    [v, t, p], [q, v, p], [p, v, t],
    [p, q, v], [t, p, v], [v, p, q],
  ];
  return rgbUnitToHex(...channels[i % 6]);
}

// porta de apps/daemon/src/design-systems/swift-colors.ts:85
export function extractSwiftColors(raw) {
  const tokens = [];
  const pattern = /(?:(?:static\s+|public\s+|private\s+|internal\s+){0,4}(?:let|var)\s+([A-Za-z_]\w*)\s*(?::[^=\n]+)?=\s*)?\bColor\s*\(([^)]*)\)/gu;
  let match;

  while ((match = pattern.exec(raw)) !== null) {
    const hex = swiftArgsToHex(match[2] || '');
    if (hex) tokens.push({ name: match[1] || '', hex });
  }
  return tokens;
}

function swiftArgsToHex(args) {
  const red = named(args, 'red');
  const green = named(args, 'green');
  const blue = named(args, 'blue');
  if (red !== null && green !== null && blue !== null) {
    return rgbUnitToHex(red, green, blue);
  }

  const hue = named(args, 'hue');
  const saturation = named(args, 'saturation');
  const brightness = named(args, 'brightness');
  if (hue !== null && saturation !== null && brightness !== null) {
    return hsbToHex(hue, saturation, brightness);
  }

  const white = named(args, 'white');
  return white === null ? null : rgbUnitToHex(white, white, white);
}

function named(args, key) {
  const pattern = new RegExp(`\\b${key}\\s*:\\s*([^,)]+)`);
  const match = args.match(pattern);
  return match ? evalSwiftNumber(match[1].trim()) : null;
}

function byteHex(value) {
  return Math.round(clamp(value) * 255).toString(16).padStart(2, '0');
}

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}
