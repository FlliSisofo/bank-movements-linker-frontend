import React from "react";

export function Input(
  props: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }
) {
  const { className = "", label, ...rest } = props;
  const input = (
    <input
      className={
        "h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-fg " +
        "placeholder:text-fg-subtle " +
        "transition-colors duration-150 " +
        "focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1 " +
        "disabled:cursor-not-allowed disabled:opacity-50 " +
        className
      }
      {...rest}
    />
  );

  if (!label) return input;

  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-fg">{label}</span>
      {input}
    </label>
  );
}
