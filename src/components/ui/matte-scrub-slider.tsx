import * as SliderPrimitive from "@radix-ui/react-slider";

const cx = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(" ");

/** Matte noise texture shared by the track and thumb. */
const MATTE =
  "[background-image:radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.22)_1px,transparent_0)] [background-size:4px_4px]";

export interface MatteScrubSliderProps {
  value: number;
  max: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

/**
 * Soft-matte scrub slider: a frosted track with a grainy thumb, used for
 * seeking in the media editor.
 */
export default function MatteScrubSlider({
  value,
  max,
  onChange,
  min = 0,
  step = 0.1,
  className,
  disabled = false,
  "aria-label": ariaLabel = "Scrub",
}: MatteScrubSliderProps) {
  return (
    <SliderPrimitive.Root
      value={[Math.min(Math.max(value, min), max)]}
      onValueChange={([next]) => onChange(next)}
      min={min}
      max={Math.max(max, min + 0.001)}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cx(
        "relative flex h-7 w-full touch-none items-center select-none",
        disabled && "opacity-45",
        className,
      )}
    >
      <SliderPrimitive.Track
        className={cx(
          "relative h-2.5 grow overflow-hidden rounded-full bg-(--fill-1) ring-1 ring-(--border) ring-inset",
          MATTE,
        )}
      >
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-(--fill-3) transition-[width] duration-75" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className={cx(
          "relative block h-5 w-5 rounded-full border border-(--border-strong) bg-(--bg-elevated) shadow-[0_2px_10px_rgba(0,0,0,0.5)] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) active:scale-110",
          MATTE,
        )}
      >
        <span className="absolute inset-[5px] rounded-full bg-(--text-secondary)" />
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  );
}
