import * as SliderPrimitive from "@radix-ui/react-slider";
import NumberFlow, { type Format } from "@number-flow/react";

const cx = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(" ");

export interface SliderNumberFlowProps {
  value: number[];
  onValueChange: (value: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  /** Number format options for the animated readout. */
  format?: Format;
  suffix?: string;
  onPointerDown?: React.PointerEventHandler<HTMLSpanElement>;
  onPointerUp?: React.PointerEventHandler<HTMLSpanElement>;
}

/**
 * Radix slider with an animated NumberFlow readout. Mirrors the
 * `slider-number-flow` API: `value` is an array (one entry per thumb).
 */
export function Slider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  className,
  format,
  suffix,
  onPointerDown,
  onPointerUp,
}: SliderNumberFlowProps) {
  return (
    <div className={cx("flex min-w-0 items-center gap-3", className)}>
      <SliderPrimitive.Root
        value={value}
        onValueChange={onValueChange}
        min={min}
        max={max}
        step={step}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        className="relative flex h-6 min-w-0 flex-1 touch-none items-center select-none"
      >
        <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-(--fill-2)">
          <SliderPrimitive.Range className="absolute h-full rounded-full bg-(--accent)" />
        </SliderPrimitive.Track>
        {value.map((_, index) => (
          <SliderPrimitive.Thumb
            key={index}
            className="block h-4 w-4 rounded-full border border-(--border-strong) bg-(--text-primary) shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) active:scale-110"
          />
        ))}
      </SliderPrimitive.Root>
      <span className="w-14 shrink-0 text-right text-[11.5px] tabular-nums text-(--text-secondary)">
        <NumberFlow value={value[0] ?? 0} format={format} />
        {suffix}
      </span>
    </div>
  );
}
