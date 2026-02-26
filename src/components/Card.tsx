import React from "react";

export function Card(props: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <div
      className={
        "bg-surface border border-border rounded-lg shadow-card " +
        (props.noPadding ? "" : "p-5 ") +
        (props.className ?? "")
      }
    >
      {props.title ? (
        <div className={props.noPadding ? "px-5 pt-5" : ""}>
          <h2 className="text-base font-semibold text-fg">{props.title}</h2>
          {props.subtitle ? (
            <p className="mt-0.5 text-sm text-fg-muted">{props.subtitle}</p>
          ) : null}
          <div className="mt-4 border-t border-border" />
        </div>
      ) : null}
      <div className={props.title && props.noPadding ? "mt-0" : props.title ? "mt-4" : ""}>
        {props.children}
      </div>
    </div>
  );
}
