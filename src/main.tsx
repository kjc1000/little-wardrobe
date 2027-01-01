import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/bricolage-grotesque";
import "./styles.css";
import { App } from "./App";
import { start, watchOtherTabs } from "./lib/store";
import { startSync } from "./lib/sync";

watchOtherTabs();
void start().then(startSync);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
