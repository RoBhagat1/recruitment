'use client';

import { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

const styles: Record<Variant, string> = {
  primary: 'bg-uma-rust text-white border border-uma-rust hover:bg-indigo-700 disabled:bg-indigo-300 disabled:border-indigo-300',
  secondary: 'bg-transparent text-uma-rust border border-uma-rust hover:bg-indigo-50 disabled:opacity-50',
  danger: 'bg-red-700 text-white border border-red-700 hover:bg-red-800 disabled:opacity-50',
  ghost: 'text-gray-600 border border-transparent hover:border-gray-300 disabled:opacity-50',
};

export default function Button({ variant = 'primary', loading, children, className = '', disabled, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-normal transition-colors cursor-pointer ${styles[variant]} ${className}`}
    >
      {loading && (
        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      )}
      {children}
    </button>
  );
}
