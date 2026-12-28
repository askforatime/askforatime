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

/** The page style: brand colours, self-hosted Baloo 2 and Nunito, and Tim's loops. */
export const style =
  "@font-face{font-family:'Baloo 2';src:url(/fonts/baloo-2.woff2) format('woff2');font-weight:400 800;font-display:swap}" +
  "@font-face{font-family:Nunito;src:url(/fonts/nunito.woff2) format('woff2');font-weight:200 1000;font-display:swap}" +
  'html{font:500 1.05rem/1.5 Nunito,system-ui,sans-serif;color:#1F2340;background:#DFF1FF}' +
  'body{margin:0}main{max-width:34rem;margin:4vh auto;padding:0 1rem}' +
  '.card{background:#fff;border:3px solid #1F2340;border-radius:22px;padding:1.5rem 1.5rem 1.75rem}' +
  '.tim{display:block;overflow:visible;margin:-.5rem 0 .25rem}' +
  '.eyebrow{margin:0;font-size:.75rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#454A6B}' +
  "h1{margin:.2rem 0 .6rem;font:800 2rem/1.1 'Baloo 2',sans-serif;letter-spacing:-.01em}" +
  'p{margin:.6rem 0}.when{font-weight:800;font-size:1.15rem}a{color:#1F2340;font-weight:700}a:hover{color:#3A4070}' +
  'label{display:block;margin:.9rem 0 0;font-weight:700}' +
  'select,input,textarea{display:block;box-sizing:border-box;width:100%;margin:.35rem 0 0;font:inherit;color:inherit;background:#fff;border:3px solid #1F2340;border-radius:14px;padding:.6rem .8rem}' +
  'select{font-weight:800;background:#FFF6DC}' +
  'button{display:block;width:100%;min-height:48px;margin:1rem 0 0;font:800 1rem Nunito,sans-serif;color:#1F2340;background:#FFC83D;border:3px solid #1F2340;border-radius:14px;cursor:pointer;box-shadow:0 4px 0 #1F2340;transition:transform .08s,box-shadow .08s}' +
  'button:active{transform:translateY(3px);box-shadow:0 1px 0 #1F2340}' +
  'button.quiet{background:#fff}form.zone{display:flex;gap:.5rem;align-items:flex-end;margin:0 0 .5rem}form.zone label{flex:1;margin:0}form.zone button{width:auto;margin:0;padding:0 1rem;box-shadow:none}' +
  ':focus-visible{outline:3px solid #FF6B5E;outline-offset:2px}' +
  "h2{margin:.4rem 0 .2rem;font:800 1.35rem/1.2 'Baloo 2',sans-serif}.fine{font-size:.9rem;color:#454A6B}" +
  'fieldset{min-width:0;margin:.9rem 0 0;padding:0;border:0}legend{padding:0;font-weight:700}' +
  '.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.4rem}' +
  'label.chip{position:relative;display:inline-flex;align-items:center;margin:0;padding:.3rem .75rem;border:3px solid #1F2340;border-radius:999px;background:#fff;font-weight:800;cursor:pointer}' +
  'label.chip:has(input:checked){background:#FFC83D}label.chip:has(input:focus-visible){outline:3px solid #FF6B5E;outline-offset:2px}' +
  'label.chip input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}' +
  '.row{display:flex;flex-wrap:wrap;gap:0 .75rem}.row>label{flex:1 1 8.5rem}[hidden]{display:none!important}' +
  'details{margin:.6rem 0}summary{cursor:pointer;font-weight:700}' +
  'code.key{display:block;margin:.6rem 0 0;padding:.6rem .8rem;overflow-wrap:anywhere;background:#FFF6DC;border:2px dashed #1F2340;border-radius:12px}' +
  "h3{margin:1rem 0 .2rem;font:800 1.1rem/1.2 'Baloo 2',sans-serif}" +
  'a.back{display:inline-flex;align-items:center;min-height:44px;margin:-.5rem 0 0}' +
  '.top{display:flex;align-items:center;gap:.9rem;margin:.75rem 0 1rem}.top .tim{flex:none;margin:0}.top h1{margin:0;font-size:1.65rem;line-height:1.15}' +
  '.account{margin:.75rem 0;border:3px solid #1F2340;border-radius:16px;overflow:hidden}.account p{margin:.5rem 0}.account span{overflow-wrap:anywhere}' +
  '.account>.failing{padding:.5rem 1rem 1.15rem;background:#FFE4E1;border-bottom:3px solid #1F2340}' +
  '.account>details{margin:0}.account>details>summary,a.pick{display:flex;align-items:center;justify-content:space-between;gap:.75rem;min-height:72px;box-sizing:border-box;padding:.75rem 1rem;font-weight:500;font-size:1rem;line-height:1.4;list-style:none}' +
  '.account>details>summary::-webkit-details-marker{display:none}.account>details>summary:focus-visible{outline-offset:-6px}.account summary svg,a.pick svg{flex:none}.account .what{display:block;font-size:.95rem}' +
  '.account>details[open]>summary{background:#FFF6DC;border-bottom:3px solid #1F2340}.account>details[open]>summary svg{transform:rotate(180deg)}' +
  '.account .inside{padding:.25rem 1rem .5rem}.account .leave{margin:0}.account .leave>summary{display:inline-flex;align-items:center;min-height:44px;font-size:.95rem;text-decoration:underline;text-underline-offset:3px;list-style:none}.account .leave>summary::-webkit-details-marker{display:none}' +
  '.account .leave[open]{margin:0 0 .5rem}.leave .row button{flex:1;margin:.25rem 0 0;box-shadow:none}' +
  '.line{display:flex;align-items:center;justify-content:space-between;gap:.75rem;min-height:52px;margin:0;line-height:1.3;cursor:auto}.line+.line{border-top:2px solid #E3E6F2}label.line{cursor:pointer}.line .fine,a.pick .fine{display:block;font-weight:500}.line form{flex:none}' +
  'button.link{width:auto;min-height:44px;margin:0;padding:0;flex:none;font-size:.95rem;font-weight:700;background:none;border:0;box-shadow:none;text-decoration:underline;text-underline-offset:3px}button.link:active{transform:none;box-shadow:none}' +
  'input[role=switch]{appearance:none;flex:none;width:54px;height:32px;margin:0;padding:3px;border-radius:99px;cursor:pointer}input[role=switch]::before{content:"";display:block;box-sizing:border-box;width:20px;height:20px;border:3px solid #1F2340;border-radius:50%;background:#fff;transition:transform .12s}' +
  'input[role=switch]:checked{background:#FFC83D}input[role=switch]:checked::before{transform:translateX(22px)}@media (prefers-reduced-motion:reduce){input[role=switch]::before{transition:none}}' +
  'a.pick{margin:.75rem 0;border:3px solid #1F2340;border-radius:16px;text-decoration:none}a.pick:hover{background:#FFF6DC}' +
  '.nav{display:flex;justify-content:space-between;gap:1rem}hr{margin:1.5rem 0;border:0;border-top:2px dashed #9AA3C7}' +
  'footer{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.75rem;margin:1rem .25rem;font-size:.85rem;color:#454A6B}' +
  ".brand{display:inline-flex;align-items:center;gap:.4rem;font:800 1rem 'Baloo 2',sans-serif;color:#1F2340}" +
  motion +
  '@media (max-width:30rem){h1{font-size:1.65rem}.card{padding:1.25rem}}';
