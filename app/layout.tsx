import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { THEME_COLOR } from "@/lib/theme";
import "./globals.css";

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const displayFace = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "NCL Arena, j4den.com", // the site would put that in by itself, and then react sees another title than its own
  description:
    "Collaborative team workspace for practicing National Cyber League challenges: shared notes, team voting, live cursors.",
  robots: {
    index: false, // no public-facing content to index
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
};

// runs in <head> before anything paints, so someone who picked light never
// sees a dark flash first. same key and attribute as the rest of j4den.com:
// "light" saved, or nothing saved and a
// device in light mode, means data-theme="light"; otherwise dark.
const themeScript = `(function(){try{var s=localStorage.getItem('theme');if(s==='light'||(!s&&matchMedia('(prefers-color-scheme: light)').matches)){document.documentElement.setAttribute('data-theme','light')}}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the script above sets data-theme before react hydrates, so the server
    // html (no attribute) and the dom can disagree on purpose
    <html
      lang="en"
      className={`${sans.variable} ${displayFace.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* the page has two looks of its own, so the Dark Reader extension stays out */}
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
