import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initLocale, isRenderableLocale, registerRenderableLocales } from "./i18n";

// Before the first render: resolves ?lang= / stored preference / browser preference, and
// sets <html lang>. The website links into the game with ?lang= for a non-English page, so
// a reader who came from a translated wiki lands in the game in the same language.
registerRenderableLocales(isRenderableLocale);
initLocale();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
