// Halo's modules for tests of the classic look: haloStyle() is false, so
// none of Halo's painters run. Any other export is a no-op function, which
// such tests never reach.
const noop = () => {};

exports.haloOff = new Proxy({}, {
  get(_target, key) {
    if (key === '__esModule') return true;
    if (key === 'haloStyle') return () => false;
    return noop;
  },
});

/** Whether an import names one of Halo's modules (ui/halo/*). */
exports.isHaloModule = (name) => /(^|\/)halo\/(halo|halo-pill|intents)$|(^|\/)halo-alert$/.test(name);
