(function (root) {
  'use strict';

  function rankForScore(score, board, limit = 10) {
    if (!Number.isInteger(score) || score <= 0 || score > 20000 || !Array.isArray(board)) return null;
    const ahead = board.filter((entry) => entry && typeof entry.tag === 'string' && /^[A-Z0-9]{3,6}$/.test(entry.tag)
      && Number.isInteger(entry.score) && entry.score >= score && entry.score <= 20000).length;
    return ahead < limit ? ahead + 1 : null;
  }

  const logic = Object.freeze({ rankForScore });
  if (typeof module !== 'undefined' && module.exports) module.exports = logic;
  if (root) root.SkyClutchLogic = logic;
})(globalThis);