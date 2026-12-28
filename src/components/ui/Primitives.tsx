import React, { useId, useState } from 'react';
import { Delete, Eye, EyeOff } from 'lucide-react';
import type { PlatformPersonality } from '../../core/types/domain';

export function getPlatformRadiusClass(platform: PlatformPersonality): string {
  switch (platform) {
    case 'android':
      return 'rounded-2xl';
    case 'ios':
      return 'rounded-xl';
    case 'windows':
    default:
      return 'rounded-lg';
  }
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  platform?: PlatformPersonality;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  platform = 'windows',
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  const radius = platform === 'android' ? 'rounded-xl' : 'rounded-lg';
  const sizeClass =
    size === 'sm'
      ? 'min-h-[38px] px-3.5 py-1.5 text-xs'
      : size === 'lg'
        ? 'min-h-[48px] px-6 py-3 text-sm'
        : 'min-h-[44px] px-5 py-2.5 text-sm';

  const variantClass = {
    primary:
      'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white shadow-sm',
    accent:
      'bg-yellow-400 hover:bg-yellow-500 dark:bg-yellow-400 dark:hover:bg-yellow-300 text-slate-950 font-semibold shadow-sm',
    secondary:
      'bg-white hover:bg-slate-50 dark:bg-[#111C33] dark:hover:bg-[#172542] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-[#24365C]',
    danger:
      'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 text-white',
    ghost:
      'bg-transparent hover:bg-slate-100 dark:hover:bg-[#172542] text-slate-700 dark:text-slate-200',
  }[variant];

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-yellow-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#070D19] disabled:opacity-50 disabled:pointer-events-none cursor-pointer ${radius} ${sizeClass} ${variantClass} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  allowToggleVisibility?: boolean;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  hint,
  error,
  allowToggleVisibility = false,
  type = 'text',
  className = '',
  id,
  ...rest
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  const [visible, setVisible] = useState(false);
  const resolvedType =
    allowToggleVisibility && type === 'password' ? (visible ? 'text' : 'password') : type;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-slate-800 dark:text-slate-200"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={resolvedType}
          className={`w-full min-h-[44px] rounded-lg border px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B1324] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 dark:focus:ring-blue-400 ${
            error
              ? 'border-red-500 dark:border-red-400'
              : 'border-slate-300 dark:border-[#24365C] hover:border-slate-400 dark:hover:border-[#344B7A]'
          } ${allowToggleVisibility ? 'pr-11' : ''} ${className}`}
          {...rest}
        />
        {allowToggleVisibility && type === 'password' && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
          >
            {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      </div>
      {error && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      {!error && hint && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      )}
    </div>
  );
};

interface SurfaceCardProps {
  children: React.ReactNode;
  platform?: PlatformPersonality;
  className?: string;
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  children,
  platform = 'windows',
  className = '',
}) => {
  const radius = getPlatformRadiusClass(platform);
  return (
    <div
      className={`bg-white dark:bg-[#111C33] border border-slate-200 dark:border-[#1E2E4D] ${radius} ${className}`}
    >
      {children}
    </div>
  );
};

interface UserAvatarProps {
  fullName: string;
  avatarDataUrl: string | null;
  size?: 'sm' | 'md' | 'lg';
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  fullName,
  avatarDataUrl,
  size = 'md',
}) => {
  const initials = fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'SP';

  const dims =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
        ? 'w-16 h-16 text-lg'
        : 'w-10 h-10 text-sm';

  if (avatarDataUrl) {
    return (
      <img
        src={avatarDataUrl}
        alt={`${fullName} profile`}
        referrerPolicy="no-referrer"
        className={`${dims} rounded-full object-cover border border-slate-200 dark:border-[#2A3E68] shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dims} rounded-full bg-blue-700 dark:bg-blue-600 text-white font-semibold flex items-center justify-center border border-blue-800/20 dark:border-blue-400/30 shrink-0 select-none`}
    >
      {initials}
    </div>
  );
};

interface PinCodePadProps {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (pin: string) => void;
  disabled?: boolean;
  label?: string;
  showKeypad?: boolean;
}

export const PinCodePad: React.FC<PinCodePadProps> = ({
  value,
  onChange,
  onComplete,
  disabled = false,
  label = '6-digit application PIN',
  showKeypad = true,
}) => {
  const handleDigit = (digit: string) => {
    if (disabled || value.length >= 6) return;
    const next = value + digit;
    onChange(next);
    if (next.length === 6 && onComplete) {
      onComplete(next);
    }
  };

  const handleBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label className="block text-sm font-medium text-slate-800 dark:text-slate-200 text-center">
          {label}
        </label>
        <div className="flex items-center justify-center gap-2.5">
          {Array.from({ length: 6 }).map((_, idx) => {
            const filled = idx < value.length;
            return (
              <div
                key={idx}
                className={`w-10 h-12 rounded-lg border flex items-center justify-center font-mono text-lg transition-colors ${
                  filled
                    ? 'border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200'
                    : 'border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] text-slate-400'
                }`}
              >
                {filled ? '•' : ''}
              </div>
            );
          })}
        </div>
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          autoComplete="one-time-code"
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            const numeric = e.target.value.replace(/\D/g, '').slice(0, 6);
            onChange(numeric);
            if (numeric.length === 6 && onComplete) {
              onComplete(numeric);
            }
          }}
          className="sr-only"
        />
      </div>

      {showKeypad && (
        <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
          {digits.map((item, i) => {
            if (item === '') {
              return <div key={i} aria-hidden="true" />;
            }
            if (item === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  disabled={disabled || value.length === 0}
                  onClick={handleBackspace}
                  aria-label="Delete digit"
                  className="min-h-[48px] rounded-xl border border-slate-200 dark:border-[#24365C] bg-slate-50 dark:bg-[#0B1324] hover:bg-slate-100 dark:hover:bg-[#172542] flex items-center justify-center text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <Delete className="w-5 h-5" />
                </button>
              );
            }
            return (
              <button
                key={item}
                type="button"
                disabled={disabled}
                onClick={() => handleDigit(item)}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-[#24365C] bg-white dark:bg-[#111C33] hover:bg-blue-50 dark:hover:bg-[#172542] text-lg font-mono font-semibold text-slate-900 dark:text-slate-100 active:scale-[0.97] transition-all cursor-pointer"
              >
                {item}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
