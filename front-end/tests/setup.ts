Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

globalThis.requestAnimationFrame = (callback) => {
  callback(performance.now());
  return 1;
};
globalThis.cancelAnimationFrame = () => undefined;
