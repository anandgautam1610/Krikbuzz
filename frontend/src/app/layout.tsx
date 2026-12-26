import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Krikbuzz Live — Real-Time Cricket Match Centre",
  description:
    "Live ball-by-ball cricket match centre with WebSocket replay, over predictions, fan chat, and grounded AI commentary.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var saved = localStorage.getItem('krikbuzz_theme');
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = 'light';
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[#ECEEF0] font-sans text-[#1A1F24] antialiased transition-colors duration-200 selection:bg-[#009270]/20 selection:text-[#007A5E] dark:bg-[#0B0F14] dark:text-[#F1F5F9] dark:selection:bg-[#009270]/30 dark:selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
