'use client';

import { useMemo, useState } from 'react';

export function CollapsibleJson({ value }: { value: unknown }) {
  const [expanded, setExpanded] = useState(false);
  const serialized = useMemo(() => JSON.stringify(value ?? null, null, 2), [value]);
  const preview = serialized.length > 180 ? `${serialized.slice(0, 180)}…` : serialized;

  return (
    <div className="grid json-panel">
      <pre className="json-block">{expanded ? serialized : preview}</pre>
      {serialized.length > 180 ? (
        <button className="copy-button json-toggle" type="button" onClick={() => setExpanded((current) => !current)}>
          {expanded ? 'Collapse' : 'Expand'}
        </button>
      ) : null}
    </div>
  );
}
