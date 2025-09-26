'use client';

import { forwardRef } from 'react';
import type { CSSProperties } from 'react';

type ButtonVariant = 'default' | 'secondary' | 'outline';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

const baseStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '0.5rem',
  padding: '0.5rem 1rem',
  fontSize: '0.95rem',
  fontWeight: 600,
  cursor: 'pointer',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  transition: 'background-color 120ms ease, color 120ms ease, border-color 120ms ease'
};

const variants: Record<ButtonVariant, CSSProperties> = {
  default: {
    backgroundColor: '#2563eb',
    color: '#ffffff'
  },
  secondary: {
    backgroundColor: '#e2e8f0',
    color: '#0f172a'
  },
  outline: {
    backgroundColor: '#ffffff',
    color: '#0f172a',
    borderColor: '#94a3b8'
  }
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', style, variant = 'default', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={className}
        style={{ ...baseStyle, ...variants[variant], ...style }}
        {...props}
      />
    );
  }
);

Button.displayName = 'Button';
