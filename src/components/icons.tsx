import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function I({ size = 16, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IPlus = (p: P) => <I {...p}><path d="M8 3.5v9M3.5 8h9" /></I>;
export const IPlay = (p: P) => <I {...p}><path d="M5 3.6v8.8a.5.5 0 0 0 .76.43l6.9-4.4a.5.5 0 0 0 0-.85l-6.9-4.4A.5.5 0 0 0 5 3.6Z" fill="currentColor" stroke="none" /></I>;
export const IStop = (p: P) => <I {...p}><rect x="4" y="4" width="8" height="8" rx="1.4" fill="currentColor" stroke="none" /></I>;
export const IPause = (p: P) => <I {...p}><path d="M5.5 4v8M10.5 4v8" strokeWidth={1.8} /></I>;
export const ISearch = (p: P) => <I {...p}><circle cx="7.2" cy="7.2" r="4.2" /><path d="m10.4 10.4 3 3" /></I>;
export const IGear = (p: P) => (
  <I {...p}>
    <path d="M2.5 5h5.6M11.9 5h1.6M2.5 11h1.6M7.9 11h5.6" />
    <circle cx="10" cy="5" r="1.9" />
    <circle cx="6" cy="11" r="1.9" />
  </I>
);
export const ISun = (p: P) => <I {...p}><circle cx="8" cy="8" r="2.8" /><path d="M8 1.5v1.3M8 13.2v1.3M14.5 8h-1.3M2.8 8H1.5M12.6 3.4l-.9.9M4.3 11.7l-.9.9M12.6 12.6l-.9-.9M4.3 4.3l-.9-.9" /></I>;
export const IMoon = (p: P) => <I {...p}><path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" /></I>;
export const IMonitor = (p: P) => <I {...p}><rect x="2" y="3" width="12" height="8" rx="1.4" /><path d="M6 13.5h4M8 11v2.5" /></I>;
export const IServer = (p: P) => (
  <I {...p}>
    <rect x="2.5" y="2.5" width="11" height="4.5" rx="1.2" />
    <rect x="2.5" y="9" width="11" height="4.5" rx="1.2" />
    <path d="M5 4.75h.01M5 11.25h.01" strokeWidth={2} />
    <path d="M8.5 4.75h2.5M8.5 11.25h2.5" />
  </I>
);
export const IDisk = (p: P) => (
  <I {...p}>
    <path d="M2.5 9.5 4.2 3.8A1.5 1.5 0 0 1 5.6 2.8h4.8a1.5 1.5 0 0 1 1.4 1l1.7 5.7" />
    <rect x="2.5" y="9.5" width="11" height="4" rx="1.2" />
    <path d="M10.6 11.5h.01" strokeWidth={2} />
  </I>
);
export const IDb = (p: P) => (
  <I {...p}>
    <ellipse cx="8" cy="3.9" rx="5" ry="1.9" />
    <path d="M3 3.9v8.2c0 1.05 2.24 1.9 5 1.9s5-.85 5-1.9V3.9M3 8c0 1.05 2.24 1.9 5 1.9S13 9.05 13 8" />
  </I>
);
export const IFolder = (p: P) => <I {...p}><path d="M2 4.6c0-.6.5-1.1 1.1-1.1h3l1.4 1.6h5.4c.6 0 1.1.5 1.1 1.1v5.7c0 .6-.5 1.1-1.1 1.1H3.1c-.6 0-1.1-.5-1.1-1.1V4.6Z" /></I>;
export const IFile = (p: P) => <I {...p}><path d="M4 2.5h5l3 3v8H4z" /><path d="M9 2.5v3h3" /></I>;
export const IDown = (p: P) => <I {...p}><path d="M8 3v10M4 9l4 4 4-4" /></I>;
export const IUp = (p: P) => <I {...p}><path d="M8 13V3M4 7l4-4 4 4" /></I>;
export const IBoth = (p: P) => <I {...p}><path d="M5 2.5v11M2.5 5 5 2.5 7.5 5M11 13.5v-11M8.5 11l2.5 2.5 2.5-2.5" /></I>;
export const ICheck = (p: P) => <I {...p}><path d="m3.5 8.3 2.8 2.8 6.2-6.4" /></I>;
export const IX = (p: P) => <I {...p}><path d="M4 4l8 8M12 4l-8 8" /></I>;
export const IAlert = (p: P) => <I {...p}><path d="M8 2.2 14.3 13H1.7z" /><path d="M8 6.5v3M8 11.3h.01" /></I>;
export const IInfo = (p: P) => <I {...p}><circle cx="8" cy="8" r="6" /><path d="M8 7.3v3.8M8 5h.01" /></I>;
export const IClock = (p: P) => <I {...p}><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.4" /></I>;
export const IFilter = (p: P) => <I {...p}><path d="M2.5 3.5h11L9.3 8.6v4.2l-2.6-1.3V8.6z" /></I>;
export const ILayers = (p: P) => <I {...p}><path d="m8 2.5 6 3.2-6 3.2-6-3.2z" /><path d="m2 8.6 6 3.2 6-3.2" /></I>;
export const IGauge = (p: P) => <I {...p}><path d="M2.6 12a6 6 0 1 1 10.8 0" /><path d="m8 9 2.8-2.8" /></I>;
export const IShield = (p: P) => <I {...p}><path d="M8 1.8 13 3.6v4.1c0 3-2.1 5.4-5 6.5-2.9-1.1-5-3.5-5-6.5V3.6z" /></I>;
export const IKey = (p: P) => <I {...p}><circle cx="5.5" cy="10.5" r="3" /><path d="m7.6 8.4 5.9-5.9M11.5 4.5l1.6 1.6M9.8 6.2l1.2 1.2" /></I>;
export const IEye = (p: P) => <I {...p}><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" /></I>;
export const IEyeOff = (p: P) => <I {...p}><path d="M2 2l12 12M6.6 4.7A6 6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 0 1-1.9 2.4M10.9 11.7A5.7 5.7 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a11 11 0 0 1 2.7-3.1" /></I>;
export const IChevron = (p: P) => <I {...p}><path d="m6 3.5 4.5 4.5L6 12.5" /></I>;
export const IChevronDown = (p: P) => <I {...p}><path d="m3.5 6 4.5 4.5L12.5 6" /></I>;
export const IMore = (p: P) => <I {...p}><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth={2.4} /></I>;
export const IRefresh = (p: P) => <I {...p}><path d="M13.3 6.5A5.5 5.5 0 0 0 3 5M2.7 9.5A5.5 5.5 0 0 0 13 11" /><path d="M3 2.3V5h2.7M13 13.7V11h-2.7" /></I>;
export const ITrash = (p: P) => <I {...p}><path d="M2.8 4.3h10.4M6.3 4.3V2.8h3.4v1.5M4.2 4.3l.7 9h6.2l.7-9" /></I>;
export const ICopy = (p: P) => <I {...p}><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4" /><path d="M10.8 5.2V3.9c0-.8-.6-1.4-1.4-1.4H3.9c-.8 0-1.4.6-1.4 1.4v5.5c0 .8.6 1.4 1.4 1.4h1.3" /></I>;
export const IExternal = (p: P) => <I {...p}><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3c0 .6-.4 1-1 1h-7c-.6 0-1-.4-1-1v-7c0-.6.4-1 1-1h3" /></I>;
export const IPlug = (p: P) => <I {...p}><path d="M5.5 2v3M10.5 2v3M3.5 5h9v2.5a4.5 4.5 0 0 1-9 0zM8 12v2.5" /></I>;
export const ITerminal = (p: P) => <I {...p}><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6" /><path d="m4.6 6.3 2 1.7-2 1.7M8.4 10h3" /></I>;
export const IScan = (p: P) => <I {...p}><path d="M2.5 5.5v-2a1 1 0 0 1 1-1h2M10.5 2.5h2a1 1 0 0 1 1 1v2M13.5 10.5v2a1 1 0 0 1-1 1h-2M5.5 13.5h-2a1 1 0 0 1-1-1v-2M5 8h6" /></I>;
export const IHistory = (p: P) => <I {...p}><path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8L2.5 5.9" /><path d="M2.5 2.8v3.1h3.1M8 5.3V8l2 1.3" /></I>;
export const IBolt = (p: P) => <I {...p}><path d="M8.8 1.8 3.5 9h4l-.8 5.2L12 7H8z" /></I>;
export const IHome = (p: P) => <I {...p}><path d="m2.5 7.2 5.5-4.7 5.5 4.7M4 6v7.5h8V6" /></I>;
export const IArrowLeft = (p: P) => <I {...p}><path d="M13 8H3M7 4 3 8l4 4" /></I>;
export const IChart = (p: P) => <I {...p}><path d="M2.5 13.5h11" /><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5" strokeWidth={1.9} /></I>;
export const IDots = IMore;
export const IPencil = (p: P) => <I {...p}><path d="M9.4 2.8 13.2 6.6 6 13.8H2.2V10z" /><path d="m8.2 4 3.8 3.8" /></I>;
export const IGrip = (p: P) => <I {...p}><path d="M6 3.2v.01M10 3.2v.01M6 8v.01M10 8v.01M6 12.8v.01M10 12.8v.01" strokeWidth={2.4} /></I>;
