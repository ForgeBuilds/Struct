import { useState } from "react";
import { openExternalUrl as openUrl } from "../lib/external";
import Applogo from "../../src/assets/images/icon.png";
import FaultyTerminal from "../3rdptycomponent/FaultyTerminal";
import { IoClose } from "react-icons/io5";

export interface PromotProps {
  isOpen: boolean;
  onClose: () => void;
}
 
export default function PROM({ isOpen, onClose }: PromotProps) {
  const [loading, setLoading] = useState(false);

  const download = async () => {
    setLoading(true);
    try {
      await openUrl("https://f-ai-labs.github.io/F-AI_HQ/downloads");
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
      <section
        aria-labelledby="promot-title"
        className="relative w-full overflow-hidden rounded-xl border border-[#A7EF9E]/30 bg-zinc-950 p-3 shadow-[0_0_30px_rgba(167,239,158,0.1)]"
      >
      {/* Interactive Terminal Background */}
      <div className="absolute inset-0 z-0 opacity-75">
        <FaultyTerminal
          tint="#A7EF9E"
          glyphs="blocks"
          scale={1.5}
          digitSize={1.2}
          timeScale={0.5}
          brightness={0.75}
          glow={0.5}
          persistence={0.5}
          mouseStrength={0.5}
          mouseGlow={0.6}
          curvature={0.1}
          vignette={0.25}
          clickEffect="glitch"
          scramble={0.5}
          scanlineIntensity={0.5}
          glitchAmount={1}
          flickerAmount={1}
          noiseAmp={1}
          chromaticAberration={0}
          mouseReact
          pageLoadAnimation
          pause={false}
          lightMode={false}
        />
      </div>

      
      <button
        type="button"
        onClick={onClose}
        aria-label="Close promotion"
        className="pointer-events-auto absolute right-2 top-2 z-20 rounded-md bg-(--fill-3) p-1.5 text-zinc-300 hover:bg-black hover:text-white"
      >
        <IoClose/>
      </button>
      <div className="pointer-events-none relative z-10 flex flex-col gap-3 rounded-lg bg-zinc-950/75 p-3 pr-8 backdrop-blur-md">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3.5">
            <img
              src={Applogo}
              alt="Struct logo"
              className="h-12 w-12 rounded-xl bg-zinc-900/90 p-1.5 shadow-md"
            />
            <div>
              <div className="flex items-center gap-2">
                <h3 id="promot-title" className="font-mono text-base font-semibold tracking-tight text-white">
                  Struct Mobile
                </h3>
                {/* <span className="rounded-full border border-[#A7EF9E]/40 bg-[#A7EF9E]/15 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#A7EF9E]">
                  New
                </span> */}
              </div>
              <p className="mt-0.5 font-mono text-xs text-zinc-300">
                Struct is on mobile devices now!
              </p>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <button
          type="button"
          disabled={loading}
          onClick={download}
          className="pointer-events-auto flex w-full items-center justify-center gap-2 rounded-lg bg-[#A7EF9E] px-4 py-2.5 font-mono text-sm font-semibold text-zinc-950 shadow-[0_0_20px_rgba(167,239,158,0.25)] transition-all duration-200 hover:bg-[#bef5b7] hover:shadow-[0_0_25px_rgba(167,239,158,0.45)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-950 border-t-transparent" />
              <span>Opening...</span>
            </>
          ) : (
            <>
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
                />
              </svg>
              <span>Download</span>
            </>
          )}
        </button>
      </div>
      </section>
  );
}
