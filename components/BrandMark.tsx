/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import { BRAND_ICONS, type BrandKey } from "../src/brandIcons";

interface BrandMarkProps {
  /** Brand key from `brandIcons.ts`; omitted when we have no logo. */
  brand?: BrandKey;
  /** Fallback label — usually the publisher — shown as initials. */
  name: string;
  /** Tile size in pixels. */
  size?: number;
}

/** Relative luminance of a `#rrggbb` colour (0 = black, 1 = white). */
function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * A brand tile for the model library: the real logo on a tinted square, or a
 * neutral initials tile for publishers Simple Icons does not cover.
 */
export default function BrandMark({ brand, name, size = 34 }: BrandMarkProps) {
  const icon = brand ? BRAND_ICONS[brand] : undefined;
  const tileStyle = { width: size, height: size, borderRadius: Math.max(8, size * 0.28) };

  if (!icon) {
    return (
      <span
        aria-hidden
        className="grid shrink-0 place-items-center border border-(--border) bg-(--fill-2) font-semibold text-[var(--text-secondary)]"
        style={{ ...tileStyle, fontSize: size * 0.34 }}
      >
        {initials(name)}
      </span>
    );
  }

  // A few marks are pure black (Ollama, Apple); lift those so they stay visible
  // on the dark surface.
  const dark = luminance(icon.hex) < 0.16;
  const glyph = dark ? "var(--text-primary)" : `#${icon.hex}`;
  const wash = dark ? "var(--fill-2)" : `#${icon.hex}1f`;

  return (
    <span
      aria-hidden
      title={icon.title}
      className="grid shrink-0 place-items-center border border-(--border)"
      style={{ ...tileStyle, background: wash }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.56}
        height={size * 0.56}
        fill={glyph}
        focusable="false"
      >
        <path d={icon.path} />
      </svg>
    </span>
  );
}
