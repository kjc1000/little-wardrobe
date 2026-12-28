import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/bricolage-grotesque";
import "./styles.css";
import { App } from "./App";
import { start } from "./lib/store";

void start();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
