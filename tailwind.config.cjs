module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eff6ff",
          100: "#dbeafe",
          200: "#bfdbfe",
          500: "#0066FF",
          600: "#0052cc",
          700: "#003d99",
        },
        surface: {
          DEFAULT: "#ffffff",
          muted: "#f4f4f5",
          raised: "#fafafa",
        },
        border: {
          DEFAULT: "#e4e4e7",
          muted: "#f4f4f5",
        },
        fg: {
          DEFAULT: "#09090b",
          muted: "#71717a",
          subtle: "#a1a1aa",
        },
        status: {
          success: "#16a34a",
          "success-muted": "#f0fdf4",
          warning: "#ca8a04",
          "warning-muted": "#fefce8",
          danger: "#dc2626",
          "danger-muted": "#fef2f2",
          info: "#0066FF",
          "info-muted": "#eff6ff",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        DEFAULT: "0.5rem",
      },
      boxShadow: {
        card: "0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 3px 0 rgb(0 0 0 / 0.03)",
        dropdown: "0 4px 6px -1px rgb(0 0 0 / 0.07), 0 2px 4px -2px rgb(0 0 0 / 0.05)",
      },
    },
  },
  plugins: [],
};
