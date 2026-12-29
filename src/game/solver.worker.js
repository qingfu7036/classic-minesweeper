import { generateSolvable } from './logic.js';

self.onmessage = ({ data }) => {
  const mines = generateSolvable(data);
  self.postMessage(mines);
};
