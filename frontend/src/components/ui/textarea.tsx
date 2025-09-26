'use client';

import { forwardRef } from 'react';

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = '', style, rows = 4, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        rows={rows}
        className={className}
        style={{
          width: '100%',
          borderRadius: '0.5rem',
          border: '1px solid #cbd5f5',
          padding: '0.65rem 0.75rem',
          fontSize: '0.95rem',
          resize: 'vertical',
          ...style
        }}
        {...props}
      />
    );
  }
);

Textarea.displayName = 'Textarea';
