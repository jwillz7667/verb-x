'use client';

import { forwardRef } from 'react';

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

type SelectOptionProps = React.OptionHTMLAttributes<HTMLOptionElement>;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = '', style, children, ...props }, ref) => {
    return (
      <select
        ref={ref}
        className={className}
        style={{
          width: '100%',
          borderRadius: '0.5rem',
          border: '1px solid #cbd5f5',
          padding: '0.5rem 0.75rem',
          fontSize: '0.95rem',
          backgroundColor: '#ffffff',
          ...style
        }}
        {...props}
      >
        {children}
      </select>
    );
  }
);

Select.displayName = 'Select';

export function SelectOption(props: SelectOptionProps) {
  return <option {...props} />;
}
