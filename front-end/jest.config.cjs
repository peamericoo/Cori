module.exports = {
  testEnvironment: "node",
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  roots: ["<rootDir>/tests"],
  moduleFileExtensions: ["ts", "tsx", "js", "json"],
  moduleNameMapper: {
    "\\.css$": "<rootDir>/tests/mocks/style.ts",
    "^@shopify/flash-list$": "<rootDir>/tests/mocks/flashList.tsx",
    "^react-native-svg$": "<rootDir>/tests/mocks/reactNativeSvg.tsx",
    "^@react-navigation/native$": "<rootDir>/tests/mocks/reactNavigationNative.ts",
    "^expo-router$": "<rootDir>/tests/mocks/expoRouter.ts",
    "^react-native-reanimated$": "<rootDir>/tests/mocks/reactNativeReanimated.ts",
  },
  clearMocks: true,
  transform: {
    "^.+\\.(ts|tsx)$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.jest.json" }],
  },
};
