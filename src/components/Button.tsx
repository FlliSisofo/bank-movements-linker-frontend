import React from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700 shadow-sm",
  secondary:
    "bg-surface border border-border text-fg hover:bg-surface-muted active:bg-surface-muted",
  ghost:
    "bg-transparent text-fg-muted hover:bg-surface-muted hover:text-fg active:bg-surface-muted",
  danger:
    "bg-status-danger text-white hover:bg-red-700 active:bg-red-800 shadow-sm",
};

export function Button(
  props: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
  }
) {
  const { className = "", variant = "primary", ...rest } = props;
  return (
    <button
      className={
        "inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium " +
        "transition-colors duration-150 " +
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 " +
        "disabled:pointer-events-none disabled:opacity-50 " +
        variantClasses[variant] +
        " " +
        className
      }
      {...rest}
    />
  );
}
