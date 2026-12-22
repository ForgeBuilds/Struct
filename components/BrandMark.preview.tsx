import BrandMark from "./BrandMark";
import type { BrandKey } from "../src/brandIcons";

const BRANDS: BrandKey[] = ["openai", "meta", "google", "qwen", "deepseek", "anthropic", "ollama"];

export default function BrandMarkPreview() {
  return (
    <div className="flex flex-wrap items-center gap-5 p-8 text-[var(--text-primary)]">
      {BRANDS.map((brand) => (
        <div key={brand} className="flex flex-col items-center gap-1.5">
          <BrandMark brand={brand} name={brand} size={32} />
          <span className="text-[10px] text-[var(--text-muted)]">{brand}</span>
        </div>
      ))}
    </div>
  );
}
