/**
 * Entry: self-hosted variable fonts (Source Serif 4 with its optical-size
 * axis and italics; Sofia Sans Semi Condensed), the style layers in cascade
 * order, and the app.
 */
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "@fontsource-variable/sofia-sans-semi-condensed/wght.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/primitives.css";
import "./styles/shell.css";
import "./styles/views.css";
import "./styles/models.css";
import "./styles/replay.css";
import "./styles/pnl.css";
import "./styles/methods.css";
import "./styles/launch.css";
import "./styles/motion.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("KARG Alpha: #root is missing from index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
