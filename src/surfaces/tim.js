/**
 * Tim, the Ask for a time character: a round yellow clock who speaks for the calendar on
 * the pages people see. One mood per page state, drawn from the same shapes as the logo,
 * each with a short CSS loop that stops under prefers-reduced-motion.
 */

const NAVY = '#1F2340';

/** Arms (and the wave's coral hand) per mood; legs, face and clock ticks are shared. */
const MOODS = {
  asking: {
    label: 'Tim waving hello',
    armL: 'M30 70 L18 82',
    armR: 'M90 52 L105 32',
    hand: true,
    mouth: 'M49 70 Q60 81 71 70',
  },
  checking: {
    label: 'Tim looking side to side',
    armL: 'M30 72 L16 80',
    armR: 'M90 72 L104 80',
    mouth: 'M52 72 H68',
  },
  found: {
    label: 'Tim pointing at the times',
    armL: 'M30 70 L18 82',
    armR: 'M94 66 L112 66',
    mouth: 'M49 70 Q60 81 71 70',
  },
  booked: {
    label: 'Tim jumping with both arms up',
    armL: 'M30 52 L15 32',
    armR: 'M90 52 L105 32',
    mouth: 'M47 68 Q60 86 73 68',
  },
  gone: {
    label: 'Tim shrugging',
    armL: 'M30 66 L14 56',
    armR: 'M90 66 L106 56',
    mouth: 'M50 75 Q60 69 70 75',
  },
};

const stroke = (d, cls, width = 5) =>
  '<path' +
  (cls ? ' class="' + cls + '"' : '') +
  ' d="' +
  d +
  '" fill="none" stroke="' +
  NAVY +
  '" stroke-width="' +
  width +
  '" stroke-linecap="round"/>';

/** Tim in one mood, as inline SVG. */
export function tim(mood = 'asking', size = 120) {
  const m = MOODS[mood] ?? MOODS.asking;
  return (
    '<svg class="tim t-' +
    mood +
    '" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 120 120" role="img" aria-label="' +
    m.label +
    '"><ellipse class="shadow" cx="60" cy="114" rx="26" ry="3.5" fill="' +
    NAVY +
    '" opacity=".14"/><g class="all">' +
    stroke('M50 96 L48 112 M70 96 L72 112') +
    stroke(m.armL, 'armL') +
    stroke(m.armR, 'armR') +
    (m.hand
      ? '<circle class="armR" cx="105" cy="32" r="5" fill="#FF6B5E" stroke="' +
        NAVY +
        '" stroke-width="3"/>'
      : '') +
    '<circle cx="60" cy="62" r="36" fill="#FFC83D" stroke="' +
    NAVY +
    '" stroke-width="5"/>' +
    stroke('M60 31 V36 M60 88 V93 M29 62 H34 M86 62 H91', '', 3) +
    '<g class="eyes"><circle cx="49" cy="57" r="4.5" fill="' +
    NAVY +
    '"/><circle cx="71" cy="57" r="4.5" fill="' +
    NAVY +
    '"/></g>' +
    stroke(m.mouth, '', 4) +
    '</g></svg>'
  );
}

/** Tim's face alone, for the lockup in the page footer. */
export const face =
  '<svg width="28" height="28" viewBox="20 22 80 80" aria-hidden="true"><circle cx="60" cy="62" r="36" fill="#FFC83D" stroke="' +
  NAVY +
  '" stroke-width="5"/><circle cx="49" cy="57" r="5" fill="' +
  NAVY +
  '"/><circle cx="71" cy="57" r="5" fill="' +
  NAVY +
  '"/><path d="M49 70 Q60 81 71 70" fill="none" stroke="' +
  NAVY +
  '" stroke-width="4.5" stroke-linecap="round"/></svg>';

/** Tim's mood loops, shared by the booking pages and the askforatime.com site. */
export const motion =
  '.eyes{transform-box:fill-box;transform-origin:center;animation:blink 4s infinite}' +
  '.t-asking .armR{transform-origin:90px 52px;animation:wave .45s ease-in-out 6 alternate}' +
  '.t-checking .eyes{animation:dart 2.4s ease-in-out infinite}' +
  '.t-found .all{animation:hop .5s ease-in-out 6 alternate}.t-found .armR{animation:poke .5s ease-in-out 6 alternate}' +
  '.t-booked .all{animation:jump .42s cubic-bezier(.3,0,.5,1) 6 alternate}' +
  '.t-booked .shadow{transform-box:fill-box;transform-origin:center;animation:shrink .42s cubic-bezier(.3,0,.5,1) 6 alternate}' +
  '.t-gone .all{transform-origin:60px 100px;animation:tilt 2.6s ease-in-out 2}.t-gone .armL,.t-gone .armR{animation:shrug 2.6s ease-in-out 2}' +
  '@keyframes blink{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}' +
  '@keyframes wave{from{transform:rotate(-6deg)}to{transform:rotate(22deg)}}' +
  '@keyframes dart{0%,10%{transform:translateX(-5px)}40%,60%{transform:translateX(5px)}90%,100%{transform:translateX(-5px)}}' +
  '@keyframes hop{from{transform:translateY(0)}to{transform:translateY(-6px)}}' +
  '@keyframes poke{from{transform:translateX(0)}to{transform:translateX(5px)}}' +
  '@keyframes jump{from{transform:translateY(2px)}to{transform:translateY(-16px)}}' +
  '@keyframes shrink{from{transform:scaleX(1)}to{transform:scaleX(.6)}}' +
  '@keyframes tilt{0%,100%{transform:rotate(0)}40%,70%{transform:rotate(-5deg)}}' +
  '@keyframes shrug{0%,100%{transform:translateY(5px)}40%,70%{transform:translateY(-3px)}}' +
  '@media (prefers-reduced-motion:reduce){.tim *,button{animation:none!important;transition:none!important}}';
