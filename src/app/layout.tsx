import type { Metadata } from 'next';
import Link from 'next/link';

import '@/app/globals.css';
import { SessionNav } from '@/components/auth/session-nav';

export const metadata: Metadata = {
  title: 'Auction MVP',
  description: 'Security-first auction MVP scaffold',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header>
          <nav>
            <Link href="/">Auction MVP</Link>
            <div className="links" style={{ alignItems: 'center' }}>
              <Link href="/auctions">Auctions</Link>
              <SessionNav />
            </div>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
