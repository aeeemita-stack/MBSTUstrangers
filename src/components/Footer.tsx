export function Footer() {
  return (
    <footer
      className="border-t backdrop-blur-md py-5 px-4 sm:px-6 theme-transition"
      style={{
        backgroundColor: 'var(--bg-footer)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
        style={{ color: 'var(--text-secondary)' }}
      >
        <p className="leading-relaxed max-w-xl">
          Unofficial, student-made project for Mawlana Bhashani Science and Technology University
          (MBSTU). Chats stay strictly in memory and are deleted when disconnected.
        </p>

        <div
          className="shrink-0 font-medium whitespace-nowrap"
          style={{ color: 'var(--text-primary)' }}
        >
          Amra MBSTU&apos;ian
        </div>
      </div>
    </footer>
  );
}
