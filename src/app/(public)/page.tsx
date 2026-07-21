import Link from 'next/link';

export default function HomePage() {
  return (
    <main>
      <div className="card">
        <h1>Auction MVP</h1>
        <p className="muted">Milestone 1 foundation is now wired. Public read pages and auth flow are ready.</p>
        <ul>
          <li>Next.js + Prisma + PostgreSQL</li>
          <li>Auth.js credentials flow</li>
          <li>Public auction listing and detail pages</li>
          <li>Atomic bid flow intentionally still disabled</li>
        </ul>
        <p>
          <Link href="/auctions">Browse auctions</Link>
        </p>
      </div>
    </main>
  );
}
