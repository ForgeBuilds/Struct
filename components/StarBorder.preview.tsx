import StarBorder from "./StarBorder";

export default function StarBorderPreview() {
  return (
    <div className="flex flex-wrap gap-6 p-10">
      <StarBorder as="button" className="rounded-lg px-6 py-3" color="var(--accent)" speed="4s" thickness={2}>
        Get started
      </StarBorder>
      <StarBorder
        as="div"
        className="rounded-xl"
        color="#f97316"
        backgroundColor="var(--bg-panel)"
        textColor="var(--text-primary)"
        speed="8s"
      >
        <div className="px-6 py-4 text-sm">Card content inside a star border</div>
      </StarBorder>
    </div>
  );
}
