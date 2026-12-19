import { useMemo } from "react";
import { useReducedMotion } from "motion/react";

interface Flake {
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  opacity: number;
}

/** Light enough to stay smooth on GPU-limited machines: a handful of
 *  composited dots instead of hundreds of animated SVG nodes. */
const FLAKE_COUNT = 60;

export default function Snowfall() {
  const reduce = useReducedMotion();

  // Generated once: re-randomising on every parent render made the snow jump.
  const flakes = useMemo<Flake[]>(
    () =>
      Array.from({ length: FLAKE_COUNT }, () => ({
        left: Math.random() * 100,
        size: 2 + Math.random() * 3.5,
        duration: 16 + Math.random() * 16,
        delay: Math.random() * 25,
        drift: (Math.random() - 0.5) * 30,
        opacity: 0.35 + Math.random() * 0.45,
      })),
    [],
  );

  if (reduce) return null;

  return (
    <div className="seasonal-snowfall" aria-hidden="true">
      {flakes.map((flake, i) => (
        <div
          key={i}
          className="seasonal-snowflake"
          style={
            {
              left: `${flake.left}%`,
              animationDelay: `-${flake.delay}s`,
              animationDuration: `${flake.duration}s`,
              "--flake-size": `${flake.size}px`,
              "--flake-drift": flake.drift,
              "--flake-opacity": flake.opacity,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
