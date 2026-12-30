import { Icon } from "./Icon";

export interface HeroProps {
  summary: string;
}

export function Hero({ summary }: HeroProps) {
  return (
    <section className="hero" aria-labelledby="page-title">
      <div className="hero-copy">
        <p className="eyebrow">Local creative archive</p>
        <h1 id="page-title">Generation history</h1>
        <p id="history-summary" className="hero-summary">
          {summary}
        </p>
      </div>
      <p className="hero-tip">
        <Icon name="image" size={17} />
        <span>
          Click an artwork to open the viewer.
          <br />
          Use the corner checkbox to select it.
        </span>
      </p>
    </section>
  );
}
