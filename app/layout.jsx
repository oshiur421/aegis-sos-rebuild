import { Inter, JetBrains_Mono, Chakra_Petch } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

const chakraPetch = Chakra_Petch({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-chakra-petch',
  display: 'swap',
});

export const metadata = {
  title: 'AEGIS // Emergency SOS Command Center',
  description:
    'AEGIS Tactical Emergency SOS Command System - Real-time surveillance, threat telemetry, and emergency dispatch dashboard.',
};

export const viewport = {
  themeColor: '#07090e',
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} ${chakraPetch.variable}`}
    >
      <body className="dark-theme">
        <div className="hud-scanlines" aria-hidden="true" />
        <div className="hud-vignette" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
