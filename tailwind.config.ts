import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        onyx: {
          950: "#09090b",
          900: "#121215",
          800: "#1c1c21",
        },
        gold: {
          DEFAULT: "#D4AF37",
          50: "#FBF7E8",
          100: "#F6ECC9",
          200: "#EDD892",
          300: "#E3C35B",
          400: "#D4AF37",
          500: "#B89423",
          600: "#93741A",
          700: "#6E5613",
          800: "#4A3A0D",
          900: "#261E07",
        },
      },
      boxShadow: {
        "gold-sm": "0 0 12px -2px rgba(212, 175, 55, 0.25)",
        "gold-md": "0 0 24px -4px rgba(212, 175, 55, 0.35)",
        "gold-lg": "0 0 36px -6px rgba(212, 175, 55, 0.45)",
        glass: "0 8px 32px 0 rgba(0, 0, 0, 0.45)",
      },
      backgroundImage: {
        "gold-gradient":
          "linear-gradient(135deg, #E3C35B 0%, #D4AF37 50%, #B89423 100%)",
        "onyx-radial":
          "radial-gradient(circle at top right, rgba(212, 175, 55, 0.08), transparent 45%)",
      },
    },
  },
  plugins: [],
};

export default config;
