import Link from 'next/link';

import { auth, signOut } from '@/auth';

export async function SessionNav() {
  const session = await auth();

  if (!session?.user?.id) {
    return (
      <div className="links">
        <Link href="/login">Login</Link>
        <Link href="/register">Register</Link>
      </div>
    );
  }

  return (
    <div className="links" style={{ alignItems: 'center' }}>
      <span className="muted">{session.user.email}</span>
      {session.user.role === 'ADMIN' ? <Link href="/admin">Admin</Link> : null}
      <form
        action={async () => {
          'use server';
          await signOut({ redirectTo: '/' });
        }}
      >
        <button type="submit" style={buttonStyle}>
          Logout
        </button>
      </form>
    </div>
  );
}

const buttonStyle = {
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid #23314f',
  background: '#11182d',
  color: '#edf2ff',
};
