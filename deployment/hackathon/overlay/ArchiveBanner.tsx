/**
 * Archive banner, added only to the hackathon build (deployment/hackathon). That version is served
 * without its API or a language model, so a new story cannot be generated; the recorded demos replay
 * from static files. The app shell is `position: fixed; inset: 0`, so the banner is a fixed 2rem strip
 * and the shell starts below it.
 */
export function ArchiveBanner() {
  return (
    <>
      <style>{`.shell{top:2rem}`}</style>
      <div className="fixed inset-x-0 top-0 z-[1000] flex h-8 items-center justify-center gap-1 overflow-hidden whitespace-nowrap bg-fis-dark px-3 text-[13px] text-white">
        <span className="truncate">
          Verze z hackathonu 4FIS, 27.–28. 11. 2026. Nový příběh tu nevygenerujete:
        </span>
        <a href="/chat?demo=1" className="shrink-0 font-semibold underline underline-offset-2">
          přehrajte ukázky
        </a>
        <span className="shrink-0">· pokračuje jako</span>
        <a
          href="https://narrata.jankominek.com"
          className="shrink-0 font-semibold underline underline-offset-2"
        >
          Narrata
        </a>
      </div>
      <div aria-hidden className="h-8 shrink-0" />
    </>
  );
}
