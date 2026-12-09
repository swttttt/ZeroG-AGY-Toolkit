declare module 'virtual:zerog-enhance-runtime' {
  /**
   * The in-window components (enhance-runtime.ts and what it imports, with the comet engine)
   * bundled into one function expression, `function (config) {…}`. Made by the server build and
   * by the tests' Vite config with scripts/lib.mjs (bundleEnhanceRuntime).
   */
  const source: string;
  export default source;
}
