"use client";

import { useState } from "react";
import { Check, Eye, EyeOff, LockKeyhole } from "lucide-react";

/** Syarat kata sandi, persis aturan server. */
export function syaratKataSandi(password: string, minimal: number) {
  return [
    { label: "Ada huruf", ok: /[A-Za-z]/.test(password) },
    { label: "Ada angka", ok: /[0-9]/.test(password) },
    { label: "Ada simbol", ok: /[^A-Za-z0-9\s]/.test(password) },
    { label: `Minimal ${minimal} karakter`, ok: password.length >= minimal },
    { label: "Tanpa spasi", ok: password.length > 0 && !/\s/.test(password) },
  ];
}

export function kataSandiValid(password: string, minimal: number): boolean {
  return syaratKataSandi(password, minimal).every((s) => s.ok);
}

type PasswordFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  minimal: number;
  placeholder?: string;
  /** Tampilkan kolom ulangi kata sandi + pesan bila tidak sama. */
  konfirmasi: string;
  onKonfirmasiChange: (value: string) => void;
};

/**
 * Kolom kata sandi dengan penanda syarat (centang hijau saat terpenuhi)
 * dan kolom konfirmasi ganda. Permintaan Andri 12 Des 2026.
 */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  minimal,
  placeholder,
  konfirmasi,
  onKonfirmasiChange,
}: PasswordFieldProps) {
  const [show, setShow] = useState(false);
  const syarat = syaratKataSandi(value, minimal);
  const tidakSama = konfirmasi.length > 0 && konfirmasi !== value;

  return (
    <>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <div className="input-with-icon password-input">
          <LockKeyhole size={19} aria-hidden="true" />
          <input
            id={id}
            name="password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder || `Minimal ${minimal} karakter`}
          />
          <button
            type="button"
            className="password-toggle"
            aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            aria-pressed={show}
            onClick={() => setShow((visible) => !visible)}
          >
            {show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
          </button>
        </div>
        <ul className="password-syarat" aria-live="polite">
          {syarat.map((s) => (
            <li key={s.label} className={s.ok ? "terpenuhi" : ""}>
              <Check size={14} aria-hidden="true" /> {s.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="field">
        <label htmlFor={`${id}-ulangi`}>Ulangi kata sandi</label>
        <input
          id={`${id}-ulangi`}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          value={konfirmasi}
          onChange={(event) => onKonfirmasiChange(event.target.value)}
          placeholder="Ketik ulang kata sandi yang sama"
          aria-invalid={tidakSama}
        />
        {tidakSama && (
          <p className="field-error" role="alert">Kata sandi tidak sama.</p>
        )}
      </div>
    </>
  );
}
