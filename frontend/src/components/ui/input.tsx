'use client';

import { forwardRef } from 'react';

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(({ className = '', style, ...props }, ref) => {
  return (
    <input
      ref={ref}
      className={className}
      style={{
        width: '100%',
        borderRadius: '0.5rem',
        border: '1px solid #cbd5f5',
        padding: '0.5rem 0.75rem',
        fontSize: '0.95rem',
        ...style
      }}
      {...props}
    />
  );
});

Input.displayName = 'Input';
