import { Icon } from "../components/Icon";
import { RouteLink } from "../components/RouteLink";
import { ThemeToggle } from "../components/ThemeToggle";

export function WelcomePage() {
  return (
    <div className="welcome-page">
      <header className="welcome-header">
        <RouteLink className="brand" to="/" aria-label="Art Studio home">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="image" size={18} />
          </span>
          <span className="brand-name brand-name-full">Art Studio</span>
          <span className="brand-name brand-name-short">Studio</span>
          <span className="brand-tag">Local</span>
        </RouteLink>
        <ThemeToggle />
      </header>
      <main className="welcome-main">
        <section className="welcome-panel" aria-labelledby="welcome-title">
          <p className="eyebrow">Local creative archive</p>
          <h1 id="welcome-title">Welcome to Art Studio</h1>
          <p className="welcome-copy">
            Generate, edit, and revisit images and videos in a private workspace backed by your
            local ComfyUI setup.
          </p>
          <RouteLink className="button button-primary welcome-cta" to="/history">
            <Icon name="image" size={17} />
            Browse history
          </RouteLink>
        </section>
      </main>
    </div>
  );
}
