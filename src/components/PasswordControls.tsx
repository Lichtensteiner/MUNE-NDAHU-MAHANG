import React, { useId, useState } from 'react';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { MIN_PASSWORD_LENGTH, evaluatePasswordStrength } from '../utils/validation';

export interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  disabled?: boolean;
  id?: string;
  name?: string;
  headerRight?: React.ReactNode;
  helperText?: string;
  leftIcon?: React.ReactNode;
  invalid?: boolean;
  errorText?: string;
}

export const PasswordField: React.FC<PasswordFieldProps> = ({
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  required = false,
  minLength,
  maxLength = 128,
  disabled = false,
  id,
  name,
  headerRight,
  helperText,
  leftIcon,
  invalid = false,
  errorText,
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2]"
        >
          {label}
        </label>
        {headerRight}
      </div>
      <div className="relative">
        {leftIcon && (
          <span
            aria-hidden="true"
            className={`absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
              invalid ? 'text-[#8B261D] dark:text-[#F2B8B5]' : 'text-[#78655A] dark:text-[#A8A093]'
            }`}
          >
            {leftIcon}
          </span>
        )}
        <input
          id={inputId}
          name={name}
          type={visible ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={errorText ? errorId : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full ${leftIcon ? 'pl-10' : 'pl-3.5'} pr-11 py-2.5 text-sm border rounded-lg bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] placeholder:text-[#78655A]/70 transition-all focus:outline-none focus:ring-2 disabled:opacity-60 disabled:cursor-not-allowed ${
            invalid
              ? 'border-[#8B261D] focus:border-[#8B261D] focus:ring-[#8B261D]/20'
              : 'border-[#DFDAD0] dark:border-[#2C3F33] focus:border-[#1B4332] dark:focus:border-[#A68438] focus:ring-[#1B4332]/20 dark:focus:ring-[#A68438]/25'
          }`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          disabled={disabled}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          aria-pressed={visible}
          title={visible ? 'Masquer' : 'Afficher'}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-[#78655A] hover:text-[#111411] hover:bg-[#EFECE4] dark:text-[#A8A093] dark:hover:text-[#F8F6F0] dark:hover:bg-[#1E261E] transition-colors cursor-pointer disabled:opacity-50"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {errorText && (
        <p id={errorId} className="mt-1 text-[11px] text-[#8B261D] dark:text-[#F2B8B5]">
          {errorText}
        </p>
      )}
      {helperText && !errorText && (
        <p className="mt-1 text-[11px] text-[#78655A] dark:text-[#B9B0A0]">{helperText}</p>
      )}
    </div>
  );
};

export interface PasswordStrengthMeterProps {
  password: string;
  confirmPassword?: string;
}

const SCORE_BAR_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[#DFDAD0] dark:bg-[#2C3F33]',
  1: 'bg-[#8B261D]',
  2: 'bg-[#A68438]',
  3: 'bg-[#1B4332]',
  4: 'bg-[#1B4332]',
};

const SCORE_TEXT_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'text-[#78655A] dark:text-[#A8A093]',
  1: 'text-[#8B261D] dark:text-[#F2B8B5]',
  2: 'text-[#8C6A22] dark:text-[#E0BE6F]',
  3: 'text-[#1B4332] dark:text-[#7FB79A]',
  4: 'text-[#1B4332] dark:text-[#7FB79A]',
};

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
  confirmPassword,
}) => {
  const result = evaluatePasswordStrength(password);
  const showConfirm = confirmPassword !== undefined && confirmPassword.length > 0;
  const matches = showConfirm && password === confirmPassword;

  const items: { ok: boolean; label: string }[] = [
    { ok: result.rules.minLength, label: `${MIN_PASSWORD_LENGTH} caractères minimum` },
    { ok: result.rules.hasUpper, label: 'Une lettre majuscule' },
    { ok: result.rules.hasLower, label: 'Une lettre minuscule' },
    { ok: result.rules.hasDigit, label: 'Un chiffre' },
    { ok: result.rules.hasSpecial, label: 'Un caractère spécial (!@#$…)' },
    { ok: result.rules.notWeak, label: 'Aucun mot ou suite prévisible' },
  ];

  return (
    <div className="rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0]/70 dark:bg-[#111411]/70 p-3 space-y-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[#5C4033] dark:text-[#C9C2B2] font-medium">
          Robustesse du mot de passe
        </span>
        <span className={`font-semibold ${SCORE_TEXT_COLORS[result.score]}`}>
          {password ? result.label : 'Non saisi'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => {
          const active = password.length > 0 && result.score >= segment;
          return (
            <div
              key={segment}
              className={`h-1.5 rounded-full transition-colors ${
                active ? SCORE_BAR_COLORS[result.score] : 'bg-[#DFDAD0] dark:bg-[#2C3F33]'
              }`}
            />
          );
        })}
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[#5C4033] dark:text-[#C9C2B2]">
        {items.map((item) => (
          <li key={item.label} className="inline-flex items-center gap-1.5">
            {item.ok ? (
              <Check className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#7FB79A] shrink-0" />
            ) : (
              <X className="w-3.5 h-3.5 text-[#78655A]/70 shrink-0" />
            )}
            <span className={item.ok ? 'text-[#1B4332] dark:text-[#7FB79A]' : ''}>
              {item.label}
            </span>
          </li>
        ))}
      </ul>

      {showConfirm && (
        <div
          className={`pt-1.5 border-t border-[#DFDAD0]/70 dark:border-[#2C3F33] inline-flex items-center gap-1.5 font-medium ${
            matches
              ? 'text-[#1B4332] dark:text-[#7FB79A]'
              : 'text-[#8B261D] dark:text-[#F2B8B5]'
          }`}
        >
          {matches ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
          <span>
            {matches
              ? 'Les deux mots de passe correspondent.'
              : 'Les deux mots de passe ne correspondent pas encore.'}
          </span>
        </div>
      )}
    </div>
  );
};
