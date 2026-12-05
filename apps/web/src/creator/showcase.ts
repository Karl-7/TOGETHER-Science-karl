// A pitching shortcut: when the teacher's lab is sodium hydroxide neutralised by hydrochloric acid, the design page
// shows the 3D film rendered for that titration (demo-video/blender) instead of the simplified side view. The films
// sit in public/media, outside the hashed assets, so the service worker does not make every visitor download them.

export interface Showcase {
  video: string;
  poster: string;
}

/** The reagents a showcase is for, each by formula or name in the app's languages (English, Swedish, Chinese). */
const TITRATION: { reagents: RegExp[]; film: Showcase } = {
  reagents: [/\bNaOH\b|sodium\s+hydroxide|natriumhydroxid|氢氧化钠|烧碱/i, /\bHCl\b|hydrochloric|saltsyra|盐酸|氯化氢/i],
  film: { video: '/media/titration.mp4', poster: '/media/titration-poster.jpg' },
};

/** The film for what the teacher has said and the plan so far, when every reagent it shows is named somewhere. */
export function showcaseFor(texts: readonly (string | null | undefined)[]): Showcase | null {
  const all = texts.filter(Boolean).join('\n');
  return TITRATION.reagents.every((r) => r.test(all)) ? TITRATION.film : null;
}
