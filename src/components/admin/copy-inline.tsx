'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export function CopyInline({ value, href }: { value: string; href?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timer = window.setTimeout(() => setCopied(false), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function onCopy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  }

  return (
    <span className="copy-inline">
      {href ? (
        <Link className="code inline-link" href={href}>
          {value}
        </Link>
      ) : (
        <span className="code">{value}</span>
      )}
      <button className="copy-button" type="button" onClick={onCopy}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}
