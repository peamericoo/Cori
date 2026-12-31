module.exports = {
  root: true,
  env: {
    es2021: true,
    node: true,
    jest: true,
  },
  parser: "@typescript-eslint/parser",
  parserOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
    ecmaFeatures: {
      jsx: true,
    },
  },
  plugins: ["@typescript-eslint", "react", "react-hooks", "react-native"],
  extends: [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
    "plugin:react/recommended",
    "plugin:react-hooks/recommended",
    "plugin:react-native/all",
    "prettier"
  ],
  settings: {
    react: {
      version: "detect",
    },
  },
  rules: {
    "react/react-in-jsx-scope": "off",
    "react-native/no-inline-styles": "off",
    "react-native/no-color-literals": "off",
    "react-native/sort-styles": "off"
  },
  overrides: [{
    files: ["**/*.web.tsx"],
    // Browser HTML accepts text. Keep the native rule for every other component.
    rules: {
      "react-native/no-raw-text": ["error", {
        skip: ["a", "span", "button", "div", "p", "h1", "h2", "h3", "strong", "small", "label", "option", "Go"],
      }],
    },
  }],
  ignorePatterns: ["node_modules", "dist"]
};
