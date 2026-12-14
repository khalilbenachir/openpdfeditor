import type { ButtonHTMLAttributes } from 'react';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary = Electric blue, accent = orange with white text */
  variant?: 'primary' | 'accent';
};

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const colors =
    variant === 'accent'
      ? 'bg-brand-orange-strong text-white hover:bg-[#b33a0b]'
      : 'bg-brand-blue text-white hover:bg-brand-blue-dark';
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${colors} ${className}`}
      {...props}
    />
  );
}
