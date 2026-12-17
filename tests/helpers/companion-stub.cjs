// Stands in for app/ui/companion/companion.ts: keeps each mood it is given, once in a row, and draws nothing.
module.exports.companionStub = () => {
  const moods = [];
  return { moods, Companion: class {
    shown = false;
    feel(mood) { if (moods.at(-1) !== mood) moods.push(mood); }
    stop() { moods.push(null); }
    paint() {}
  } };
};
