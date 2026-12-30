import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Studio } from "./Studio";
import { WelcomePage } from "./components/WelcomePage";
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

  return route === "history" ? <Studio /> : <WelcomePage />;
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(<App />);
}
