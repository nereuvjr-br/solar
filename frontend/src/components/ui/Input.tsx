// src/components/ui/Input.tsx
import clsx from "clsx";
import { type InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label:  string;
  hint?:  string;
  error?: string;
}

export function Input({ label, hint, error, className, ...props }: InputProps) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-gray-300 font-medium">{label}</span>
      <input
        {...props}
        className={clsx(
          "bg-gray-800 border rounded-lg px-3 py-2 text-sm text-white",
          "focus:outline-none focus:ring-2 focus:ring-solar-500",
          "placeholder:text-gray-600",
          error ? "border-red-500" : "border-gray-700",
          className,
        )}
      />
      {hint  && !error && <span className="text-xs text-gray-500">{hint}</span>}
      {error && <span className="text-xs text-red-400">{error}</span>}
    </label>
  );
}

interface ToggleProps {
  label:    string;
  checked:  boolean;
  onChange: (v: boolean) => void;
  hint?:    string;
}

export function Toggle({ label, checked, onChange, hint }: ToggleProps) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <div className="relative mt-0.5">
        <input
          type="checkbox"
          className="sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <div className={clsx(
          "w-10 h-6 rounded-full transition-colors",
          checked ? "bg-solar-500" : "bg-gray-700",
        )} />
        <div className={clsx(
          "absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-4" : "translate-x-0",
        )} />
      </div>
      <div>
        <span className="text-sm text-gray-300 font-medium">{label}</span>
        {hint && <p className="text-xs text-gray-500 mt-0.5">{hint}</p>}
      </div>
    </label>
  );
}
