// Darker light-theme variants for Atom Material's bright single-colour UI icons.
//
// Atom Material draws most UI icons (tool windows, toolbars, run widget) in one bright colour meant for dark
// themes, e.g. the "…" dots in #FFEB3B. On OpenIDEA's light surfaces they almost vanish. For such an icon the
// converter writes a copy whose too-light colours are darkened (same hue and saturation, lower HSL lightness)
// until they reach WCAG's 3:1 for graphical objects on every light background below. The original stays the
// dark-theme variant, so dark themes look exactly as before.

// OpenIDEA's light theme: --bg-frame (tool window stripe, main toolbar, status bar) and --bg-island / --bg-app.
export const LIGHT_BACKGROUNDS = ['#E9EAEE', '#FFFFFF'];
export const MIN_CONTRAST = 3;
// Near-white details (highlights, glyphs drawn on a coloured shape) keep their colour, unless the icon has nothing
// else: then they are the icon.
const NEAR_WHITE = 0.9;

const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
// Paint inside a tag: fill/stroke/stop-color attributes and the same properties in a style attribute.
const PAINT = /((?:\s(?:fill|stroke|stop-color|flood-color)\s*=\s*")|(?:[;"\s](?:fill|stroke|stop-color|flood-color)\s*:\s*))(#[0-9a-f]{3,8})\b/gi;
// Elements OpenIDEA recolours itself (accent colour): left alone.
const HOST_TINTED = /\sdata-(?:themed|tint)\s*=\s*"true"/;

const expand = hex => {
  const h = hex.slice(1);
  return h.length <= 4 ? [...h].map(c => c + c).join('') : h;
};
const rgb = hex => {
  const h = expand(hex);
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
};
const alphaOf = hex => {
  const h = expand(hex);
  return h.length === 8 ? h.slice(6) : '';
};

export function luminance(hex) {
  const [r, g, b] = rgb(hex).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const minContrast = hex => Math.min(...LIGHT_BACKGROUNDS.map(bg => contrast(hex, bg)));

function toHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function toHex([h, s, l]) {
  const channel = n => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + [0, 8, 4].map(n => channel(n).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// The colour itself when it already reads on light backgrounds; else the lightest darker shade that does.
export function darken(hex) {
  if (minContrast(hex) >= MIN_CONTRAST) return hex;
  const [h, s, l] = toHsl(rgb(hex));
  for (let step = Math.floor(l * 100); step >= 0; step--) {
    const candidate = toHex([h, s, step / 100]);
    if (minContrast(candidate) >= MIN_CONTRAST) return candidate + alphaOf(hex).toUpperCase();
  }
  return '#000000' + alphaOf(hex);
}

// Paint colours an icon shows, other than those OpenIDEA recolours.
export function paintColors(svg) {
  const colors = [];
  for (const [tag] of svg.matchAll(/<[a-zA-Z][^>]*>/g)) {
    if (HOST_TINTED.test(tag)) continue;
    for (const [, , color] of tag.matchAll(PAINT)) colors.push(color);
  }
  return colors;
}

// The light-theme variant of an SVG, or null when every colour already reads on light backgrounds.
export function lightVariant(svg) {
  const colors = paintColors(svg).filter(color => alphaOf(color) !== '00');
  const isWhite = color => toHsl(rgb(color))[2] > NEAR_WHITE;
  const keepWhite = colors.some(color => !isWhite(color));
  const replace = new Map();
  for (const color of colors) {
    if (keepWhite && isWhite(color)) continue;
    const darker = darken(color);
    if (darker.toUpperCase() !== color.toUpperCase()) replace.set(color.toUpperCase(), darker);
  }
  if (!replace.size) return null;
  return svg.replace(/<[a-zA-Z][^>]*>/g, tag => (HOST_TINTED.test(tag) ? tag
    : tag.replace(PAINT, (match, prefix, color) => prefix + (replace.get(color.toUpperCase()) ?? color))));
}
