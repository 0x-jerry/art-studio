import { NavLink } from "react-router";
import { Icon } from "./Icon";

function linkClass({ isActive }: { isActive: boolean }) {
  return `nav-link${isActive ? " active" : ""}`;
}

export function AppNav() {
  return (
    <nav className="primary-nav" aria-label="Primary">
      <NavLink to="/history" className={linkClass}>
        <Icon name="image" size={16} />
        <span className="nav-label">Gallery</span>
      </NavLink>
      <NavLink to="/draw" className={linkClass}>
        <Icon name="edit" size={16} />
        <span className="nav-label">Draw</span>
      </NavLink>
      <NavLink to="/chat" className={linkClass}>
        <Icon name="chat" size={16} />
        <span className="nav-label">Chat</span>
      </NavLink>
      <NavLink to="/settings" className={linkClass}>
        <Icon name="sliders" size={16} />
        <span className="nav-label">Settings</span>
      </NavLink>
    </nav>
  );
}
