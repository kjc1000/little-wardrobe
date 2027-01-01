import { useEffect, useSyncExternalStore } from "react";
import { House, Plus, Settings as Cog, Shirt } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Toasts } from "./components/ui";
import { start, useApp } from "./lib/store";
import { Home } from "./pages/Home";
import { KidPage } from "./pages/Kid";
import { Add } from "./pages/Add";
import { Settings } from "./pages/Settings";
import { Join } from "./pages/Sharing";

const useHash = () =>
  useSyncExternalStore((l) => { addEventListener("hashchange", l); return () => removeEventListener("hashchange", l); }, () => location.hash);

const TABS = [
  { to: "", label: "Kids", Icon: House },
  { to: "add", label: "Add", Icon: Plus },
  { to: "settings", label: "Settings", Icon: Cog },
];

export function App() {
  const hash = useHash();
  const app = useApp();
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [page = "", id = ""] = path.split("/");
  const params = new URLSearchParams(query);
  const { needRefresh: [updateReady], updateServiceWorker } = useRegisterSW();

  useEffect(() => {
    document.title = `${{ add: "Add clothes", settings: "Settings", join: "Join", kid: "Wardrobe" }[page] ?? "Kids"} — Little Wardrobe`;
    scrollTo(0, 0);
  }, [page, id]);

  const waiting = app.status === "ready" ? (app.queue?.drafts.length ?? 0) : 0;
  return (
    <div className="mx-auto min-h-dvh max-w-xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)]">
      <header className="flex items-center gap-2 py-3 font-display font-bold"><Shirt aria-hidden className="size-5 text-primary" /> Little Wardrobe</header>
      {updateReady && (
        <div className="panel mb-4 flex items-center justify-between gap-3">
          <span className="font-semibold">A new version is ready.</span>
          <button className="btn btn-main" onClick={() => updateServiceWorker(true)}>Update</button>
        </div>
      )}
      <main>
        {app.status === "loading" && <p className="py-10 text-center text-dim">Opening your wardrobe…</p>}
        {app.status === "error" && (
          <div role="alert" className="panel space-y-3 text-center">
            <h1 className="text-xl">Couldn't open your wardrobe</h1>
            <p className="text-dim">Your clothes haven't been deleted. The phone couldn't read them just now ({app.message}).</p>
            <button className="btn btn-main" onClick={() => void start()}>Try again</button>
          </div>
        )}
        {app.status === "ready" && (
          page === "kid" ? <KidPage key={id} id={id} />
          : page === "add" ? <Add key={query} kidParam={params.get("kid")} start={params.get("size")} />
          : page === "settings" ? <Settings />
          : page === "join" ? <Join code={params.get("c")} />
          : <Home />
        )}
      </main>
      <Toasts />
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-xl grid-cols-3">
          {TABS.map(({ to, label, Icon }) => {
            const on = page === to || (to === "" && page === "kid");
            return (
              <a key={to} href={`#/${to}`} aria-current={on ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${on ? "text-primary" : "text-dim"}`}>
                <Icon aria-hidden className="size-5" />
                {label}{to === "add" && waiting > 0 && ` (${waiting})`}
              </a>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
