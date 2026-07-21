'use client';

import type { CSSProperties } from 'react';
import { useActionState } from 'react';

import { registerAction, type RegisterActionState } from '@/app/(public)/register/actions';

const initialState: RegisterActionState = {};

export function RegisterForm() {
  const [state, formAction, isPending] = useActionState(registerAction, initialState);

  return (
    <form action={formAction} className="card" style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
      <h1>Register</h1>
      <label>
        <div className="muted">Nama</div>
        <input name="name" type="text" minLength={2} maxLength={80} style={inputStyle} />
      </label>
      <label>
        <div className="muted">Email</div>
        <input name="email" type="email" required style={inputStyle} />
      </label>
      <label>
        <div className="muted">Password</div>
        <input name="password" type="password" required minLength={12} style={inputStyle} />
      </label>
      {state.error ? <p style={{ color: '#ff9da1' }}>{state.error}</p> : null}
      <button type="submit" disabled={isPending} style={buttonStyle}>
        {isPending ? 'Creating account...' : 'Create account'}
      </button>
    </form>
  );
}

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '12px 14px',
  marginTop: 6,
  borderRadius: 10,
  border: '1px solid #23314f',
  background: '#0b1020',
  color: '#edf2ff',
};

const buttonStyle: CSSProperties = {
  padding: '12px 14px',
  borderRadius: 10,
  border: 'none',
  background: '#5b8cff',
  color: '#fff',
  fontWeight: 600,
};
