export type IconName =
  | "refresh"
  | "moon"
  | "sun"
  | "more"
  | "chevronDown"
  | "chevronsLeft"
  | "chevronsRight"
  | "calendar"
  | "close"
  | "arrowLeft"
  | "arrowRight"
  | "download"
  | "copy"
  | "check"
  | "trash"
  | "power"
  | "external"
  | "image"
  | "layers"
  | "sliders"
  | "play"
  | "alert"
  | "edit"
  | "chat";

export interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === "refresh" && (
        <>
          <path d="M20 11a8 8 0 0 0-14.9-3" />
          <path d="M4 4v4h4" />
          <path d="M4 13a8 8 0 0 0 14.9 3" />
          <path d="M20 20v-4h-4" />
        </>
      )}
      {name === "moon" && <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />}
      {name === "sun" && (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      )}
      {name === "more" && (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      )}
      {name === "chevronDown" && <path d="m6 9 6 6 6-6" />}
      {name === "chevronsLeft" && <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />}
      {name === "chevronsRight" && <path d="m13 7 5 5-5 5M6 7l5 5-5 5" />}
      {name === "calendar" && (
        <>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M8 3v4M16 3v4M3 10h18" />
        </>
      )}
      {name === "close" && <path d="M6 6l12 12M18 6 6 18" />}
      {name === "arrowLeft" && <path d="m15 18-6-6 6-6" />}
      {name === "arrowRight" && <path d="m9 18 6-6-6-6" />}
      {name === "download" && (
        <>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </>
      )}
      {name === "copy" && (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
        </>
      )}
      {name === "check" && <path d="m5 12 4.5 4.5L20 7" />}
      {name === "trash" && (
        <>
          <path d="M4 7h16" />
          <path d="M9 7V4h6v3" />
          <path d="m6 7 1 13h10l1-13" />
          <path d="M10 11v5M14 11v5" />
        </>
      )}
      {name === "power" && (
        <>
          <path d="M12 2v10" />
          <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
        </>
      )}
      {name === "external" && (
        <>
          <path d="M14 4h6v6" />
          <path d="M20 4 10 14" />
          <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
        </>
      )}
      {name === "image" && (
        <>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="m21 15-4.5-4.5L7 20" />
        </>
      )}
      {name === "layers" && (
        <>
          <path d="m12 3 9 5-9 5-9-5 9-5Z" />
          <path d="m3 13 9 5 9-5" />
          <path d="m3 17 9 5 9-5" />
        </>
      )}
      {name === "sliders" && (
        <>
          <path d="M4 7h8M16 7h4M4 17h2M10 17h10" />
          <circle cx="14" cy="7" r="2" />
          <circle cx="8" cy="17" r="2" />
        </>
      )}
      {name === "play" && <path d="M8 5v14l11-7-11-7Z" fill="currentColor" stroke="none" />}
      {name === "alert" && (
        <>
          <path d="M10.3 3.8 2.5 17.2A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.8L13.7 3.8a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </>
      )}
      {name === "edit" && (
        <>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
        </>
      )}
      {name === "chat" && (
        <>
          <path d="M21 11.5a8 8 0 0 1-8 8H7l-4 2 1.2-5.2A8 8 0 1 1 21 11.5Z" />
          <path d="M8.5 11.5h7M8.5 8.5h4" />
        </>
      )}
    </svg>
  );
}
