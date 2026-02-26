import React from "react";

export function Table(props: {
  headers: string[];
  children: React.ReactNode;
  compact?: boolean;
}) {
  const cellPad = props.compact ? "px-3 py-1.5" : "px-4 py-2.5";
  return (
    <div className="overflow-auto rounded-lg border border-border">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-surface-muted">
            {props.headers.map((h) => (
              <th
                key={h}
                className={
                  "text-left font-medium text-fg-muted text-xs uppercase tracking-wider " +
                  cellPad
                }
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border [&>tr]:transition-colors [&>tr:hover]:bg-surface-raised">
          {props.children}
        </tbody>
      </table>
    </div>
  );
}
