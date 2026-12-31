import { tim } from '../src/surfaces/tim.js';
import { DEMO, signupForm } from './layout.mjs';

const step = (n, title, text) =>
  '<li class="card step"><span class="num" aria-hidden="true">' +
  n +
  '</span><h3>' +
  title +
  '</h3><p>' +
  text +
  '</p></li>';

const chat = (who, text) => '<p class="msg ' + who + '">' + text + '</p>';

/** The homepage body: the boards Ivan reviewed on the brand canvas, made real. */
export function home() {
  return (
    // Hero
    '<section class="hero"><div class="wrap split">' +
    '<div class="lead"><h1>Need a time?<br>Ask Tim.</h1>' +
    '<p class="big">Ask for a time is the friendly booking link that works for people and for their AI assistants. Share one link, and Tim finds a time that suits everyone.</p>' +
    '<p class="actions"><a class="btn" href="#ways">Get your link</a>' +
    '<a class="btn quiet" href="/guides/self-host/">Run it yourself, free</a></p></div>' +
    '<div class="demo" aria-label="An example booking link">' +
    '<div class="speaker">' +
    tim('asking', 200) +
    '<p class="bubble">I found three<br>times with Sam!</p></div>' +
    '<div class="card picker"><p class="url">sam.askforatime.com</p>' +
    '<span class="slot">Tue 10:00</span><span class="slot pick">Tue 2:30</span><span class="slot">Wed 9:00</span></div>' +
    '<p class="try"><a class="link" href="' +
    DEMO +
    '" rel="noopener">Try a real one</a>. It’s a demo: the booking and its emails are real, but nobody will be at the meeting.</p>' +
    '</div></div></section>' +
    // How it works
    '<section id="how" class="wrap block"><div class="intro"><h2>Three steps. No back and forth.</h2>' +
    '<p>No account for your guests, no grid of forty time slots, and nothing to learn.</p></div>' +
    '<ol class="grid three">' +
    step(
      1,
      'Connect your calendar',
      "Tim finds when you're busy, in every calendar you keep. He never keeps or shares what your meetings are about.",
    ) +
    step(
      2,
      'Share your link',
      'Put it in your email signature, your bio, or a text message. <a href="/guides/share-your-link/">Where to share it</a>',
    ) +
    step(
      3,
      'They ask, Tim books',
      'Your guest picks a time, or their AI assistant does it for them. Everyone gets a link to move or cancel it.',
    ) +
    '</ol></section>' +
    // For assistants
    '<section id="agents" class="dark"><div class="wrap split block">' +
    '<div class="lead"><h2>Your assistant can ask, too.</h2>' +
    '<p class="big">Most booking pages were built for people clicking around. Tim also speaks to AI assistants directly, so "find me thirty minutes with Sam" just works in Claude, ChatGPT or your own agent.</p>' +
    '<p class="chips"><span>MCP</span><span>OpenAPI</span><span>A2A</span><span>CLI</span><span>llms.txt</span></p>' +
    '<p><a class="btn" href="/guides/connect-assistants/">Connect your assistant</a></p></div>' +
    '<div class="chat" aria-label="An example conversation with an AI assistant">' +
    chat('me', 'Find me 30 minutes with Sam next week.') +
    chat(
      'ai',
      'Sam has Tuesday at 10:00, Tuesday at 2:30 or Wednesday at 9:00. Tuesday at 2:30 fits your calendar best.',
    ) +
    chat('me', 'Book it.') +
    chat(
      'ai done',
      "Done. Tuesday at 2:30 is held for you. Tap the link in Sam's email to confirm.",
    ) +
    '</div></div></section>' +
    // Trust
    '<section class="wrap block"><div class="intro"><h2>Assistants ask. People decide.</h2>' +
    '<p>Letting software book on your behalf should never mean surprises on your calendar.</p></div>' +
    '<ul class="grid three">' +
    '<li class="card"><h3>Held until they say yes</h3><p>When an assistant books, the time is held and the guest gets an email. It reaches the calendar only once a person confirms.</p></li>' +
    '<li class="card"><h3>Passes for people you trust</h3><p>Give a regular a pass, and their assistant books with you straight away, no email needed.</p></li>' +
    '<li class="card"><h3>One set of rules, every door</h3><p>The page, the API and every assistant follow the same hours and limits. Nothing is possible in one place that is not in all of them.</p></li>' +
    '</ul></section>' +
    // Two ways
    '<section id="ways" class="tint"><div class="wrap block"><div class="intro"><h2>Two ways to get Tim.</h2>' +
    '<p>Booking with you is always free for your guests and their assistants.</p></div>' +
    '<div class="grid two">' +
    '<div class="card plan"><h3>Let us host it</h3><p class="price">$19.99 a year</p>' +
    '<p>Same Tim, nothing to set up. Pick a name, connect your calendar, and your link is live in two minutes. Try it for 30 days for $0.99, then $1.99 a month or $19.99 a year, plus tax where it applies.</p>' +
    '<ul class="ticks"><li>you.askforatime.com</li><li>Checks Google, Microsoft and Apple calendars</li><li>Works with AI assistants</li><li>Nothing to install or update</li></ul>' +
    '<p class="soon">Opening soon</p>' +
    signupForm() +
    '<p><a class="link" href="/guides/hosted/">How it will work</a></p></div>' +
    '<div class="card plan"><h3>Run it yourself</h3><p class="price">Free</p>' +
    '<p>The whole thing is an open template. Deploy it to your own Cloudflare account, on your own domain, and keep your data to yourself.</p>' +
    '<ul class="ticks"><li>Your own domain</li><li>Your data stays in your account</li><li>Works with AI assistants</li><li>About 45 minutes to set up</li></ul>' +
    '<p class="actions"><a class="btn quiet" href="/guides/self-host/">Read the setup guide</a></p></div>' +
    '</div>' +
    '<p class="teams"><strong>For teams:</strong> Tim in Slack books teammates and outside guests at one flat price per workspace, not per seat. Coming soon.</p>' +
    '</div></section>' +
    // Closing
    '<section class="wrap block closing">' +
    tim('booked', 140) +
    '<div><h2>Go on, ask for a time.</h2><p class="actions"><a class="btn" href="#ways">Get your link</a><a class="link" href="/guides/questions/">Questions, answered</a></p></div>' +
    '</section>'
  );
}
