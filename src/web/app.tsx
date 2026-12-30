import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HistoryPage } from "./views/HistoryPage";
import { WelcomePage } from "./views/WelcomePage";
import { useRoute } from "./router";

const PAGE_TITLES = {
  welcome: "Art Studio",
  history: "Art Studio — Generation History",
} as const;

function App() {
  const route = useRoute();

  useEffect(() => {
    document.title = PAGE_TITLES[route];
  }, [route]);

  return route === "history" ? <HistoryPage /> : <WelcomePage />;
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(<App />);
}
