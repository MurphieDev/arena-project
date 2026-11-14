// src/components/PlatformLogo.tsx
import { useState } from 'react';
import { getPlatform } from '../config/bettingPlatforms';

export function PlatformLogo({ platform, size = 20 }: { platform?: string; size?: number }) {
  const p = getPlatform(platform);
  const [failed, setFailed] = useState(false);

  if (p.logo && !failed) {
    return (
      <img
        src={p.logo}
        alt={p.name}
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className="rounded-md object-contain shrink-0"
      />
    );
  }
  return (
    <div
      style={{ width: size, height: size, background: p.accent }}
      className="rounded-md flex items-center justify-center text-white font-black shrink-0"
      title={p.name}
    >
      <span style={{ fontSize: Math.max(8, size * 0.55) }}>{p.name[0]}</span>
    </div>
  );
}
