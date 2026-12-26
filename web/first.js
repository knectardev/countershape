// Shows drawings from the first edition of the game. They are finished and stay as they were.
import { auditGame } from './lib/v1/ledger.js';
import { renderSvg, renderTurn } from './lib/v1/render.js';
import { callText, describe } from './lib/v1/rules.js';

export { describe, renderSvg };
export const audit = auditGame;
export const layers = (turns) => turns.map((t) => renderTurn(t, 'game')).join('');
export const call = (turns, i) => callText(turns[i].call, turns.slice(0, i));
