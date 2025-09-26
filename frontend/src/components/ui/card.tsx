'use client';

import type { HTMLAttributes } from 'react';

export function Card({ className = '', style, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={className}
      style={{
        borderRadius: '0.75rem',
        border: '1px solid #e2e8f0',
        backgroundColor: '#ffffff',
        padding: '1rem',
        boxShadow: '0 10px 15px -3px rgba(15, 23, 42, 0.08)',
        ...style
      }}
      {...props}
    >
      {children}
    </div>
  );
}
