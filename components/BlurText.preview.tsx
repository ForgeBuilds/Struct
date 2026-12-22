import BlurText from "./BlurText";

export default function BlurTextPreview() {
  return (
    <div className="space-y-10 p-10 text-[var(--text-primary)]">
      <BlurText text="Blurred in by words" animateBy="words" direction="top" delay={80} className="text-2xl font-semibold" />
      <BlurText text="Letters, hover to replay" animateBy="letters" direction="bottom" trigger="hover" className="text-xl" />
      <BlurText text="Click me" trigger="click" className="text-lg" loop={false} />
    </div>
  );
}
