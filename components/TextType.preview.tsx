import TextType from "./TextType";

export default function TextTypePreview() {
  return (
    <div className="space-y-8 p-10 text-[var(--text-primary)]">
      <TextType text={["Typing in Struct.", "A second sentence."]} className="text-xl" />
      <TextType
        text="No cursor, faster typing."
        showCursor={false}
        typingSpeed={20}
        className="text-sm text-[var(--text-secondary)]"
      />
    </div>
  );
}
