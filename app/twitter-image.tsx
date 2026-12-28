// X and other "large image" cards use the same picture as the Open Graph card.
// (Next reads the route config from this file itself, so it is spelled out
// here instead of re-exported.)
import OpengraphImage from "./opengraph-image";

export const alt =
  "AI Playground: ten GenAI tools in one Next.js app, plus Splitzy, an AI expense tracker";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default OpengraphImage;
