export function Footer() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1722] py-5 px-4 sm:px-6 transition-colors">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <p className="leading-relaxed max-w-xl">
          Unofficial, student-made project for Mawlana Bhashani Science and Technology University
          (MBSTU). Chats stay strictly in memory and are deleted when disconnected.
        </p>

        <div className="shrink-0 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
          Amra MBSTU&apos;ian
        </div>
      </div>
    </footer>
  );
}
