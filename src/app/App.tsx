import { useEffect, useState } from "react";
import type { Scenario } from "../core";
import { SCENARIOS } from "./data";
import { Author } from "./pages/Author";
import { Home } from "./pages/Home";
import { Record } from "./pages/Record";
import { Workspace } from "./pages/Workspace";

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const [extra, setExtra] = useState<Scenario[]>([]);
  const instructor = new URLSearchParams(location.search).has("instructor");
  const [, route, arg] = hash.replace(/^#/, "").split("/");

  const find = (id: string) => extra.find((s) => s.id === id) ?? SCENARIOS.get(id);

  let page;
  if (route === "job" && arg && find(arg)) page = <Workspace key={arg} sc={find(arg)!} instructor={instructor} />;
  else if (route === "record") page = <Record />;
  else if (route === "author")
    page = (
      <Author
        onLoad={(sc) => {
          setExtra((list) => [...list.filter((s) => s.id !== sc.id), sc]);
          location.hash = `#/job/${sc.id}`;
        }}
      />
    );
  else page = <Home extra={extra} />;

  const nav = (r: string, label: string) => (
    <a href={`#/${r}`} aria-current={(route ?? "") === r ? "page" : undefined}>
      {label}
    </a>
  );

  return (
    <>
      <header className="topbar no-print">
        <a href="#/" className="brand">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <path d="M3 22 Q10 2 16 16 T29 10" fill="none" stroke="currentColor" strokeWidth="3" />
          </svg>
          LoopBench
        </a>
        <nav>
          {nav("", "Jobs")}
          {nav("record", "Training record")}
          {nav("author", "Scenario checker")}
        </nav>
        {instructor && <span className="badge warn">Instructor mode</span>}
      </header>
      <div className="page">{page}</div>
    </>
  );
}
