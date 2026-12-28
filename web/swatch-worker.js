// Paints the pictures on the texture buttons away from the page, so that drawing stays smooth.
import { painter } from './swatch.js';

const paint = painter((made) => postMessage(made));
onmessage = ({ data }) => paint(data);
