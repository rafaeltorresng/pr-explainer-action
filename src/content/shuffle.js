/**
 * Models favour one answer position. Options are reordered with a seed taken
 * from the pull request, so a re-run of the same page keeps the same order and
 * the right answers spread evenly across positions.
 */

function hash(value) {
  let state = 2166136261;
  for (const char of String(value)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return state >>> 0;
}

function createRandom(seed) {
  let state = hash(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function moveAnswer(item, position, random) {
  const answer = item.options[item.answer];
  const options = shuffle(item.options.filter((_, index) => index !== item.answer), random);
  const target = Math.min(position, options.length);
  options.splice(target, 0, answer);
  return { ...item, options, answer: target };
}

function shuffleAnswers(explanation, seed) {
  const random = createRandom(seed);
  const positions = [];
  while (positions.length < explanation.quiz.length) positions.push(...shuffle([0, 1, 2, 3], random));

  const { predict } = explanation.idea;
  return {
    ...explanation,
    idea: {
      ...explanation.idea,
      predict: predict && moveAnswer(predict, Math.floor(random() * predict.options.length), random)
    },
    quiz: explanation.quiz.map((item, index) => moveAnswer(item, positions[index], random))
  };
}

module.exports = { shuffleAnswers };
