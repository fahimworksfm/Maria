import "@fontsource-variable/figtree";
import "./globals.css";
import type { Metadata, Viewport } from "next";

// iPhone screens in CSS pixels and their pixel ratio: [width, height, ratio].
const SPLASH: [number, number, number][] = [
  [430, 932, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [375, 812, 3],
  [414, 896, 2],
  [375, 667, 2],
];

export const metadata: Metadata = {
  title: "Tether",
  description: "A private space for two.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Tether",
    statusBarStyle: "black-translucent",
    // iOS launch screens, one per iPhone screen size (scripts/icons/render-icons.js).
    startupImage: SPLASH.map(([w, h, r]) => ({
      url: `/splash/iphone-${w * r}x${h * r}.png`,
      media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
    })),
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    // iOS ignores SVG for the home-screen icon; it needs this PNG.
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#111318" },
  ],
  // No maximumScale / userScalable: pinch-zoom stays available for anyone who
  // needs larger text.
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light" suppressHydrationWarning>
      <head>
        {/* Resolve the palette before first paint. Without this, a dark-mode
            viewer gets a full flash of the light ground on every navigation. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var m=localStorage.getItem('tether:mode')||'system';var d=m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-mode',d?'dark':'light')}catch(e){}})()`,
          }}
        />
      </head>
      <body className="min-h-screen">
        {children}
      </body>
    </html>
  );
}
