// The "Save video" window: pick what the video shows, wait while it is made here, then share or save it.
import { FREE, KINDS } from './moments.js';
import { $, el } from './shared.js';

const dialog = $('video'), touch = matchMedia('(pointer: coarse)');
const picked = { shape: 'reel', show: 'both', kind: 'cell' }, ABOUT = {
  reel: 'Tall, 1080 by 1920. Fills the screen in Reels and Stories.',
  post: '4 by 5, 1080 by 1350. Stands well among your posts.',
};
let film = null, own = null, job = null, made = null; // `own` is the motion as it was last set on the page

function show(part, problem = '') {
  for (const name of ['pick', 'wait', 'done']) $(`video-${name}`).hidden = name !== part;
  $('video-error').textContent = problem;
  $('video-title').textContent = { pick: drawing?.volume?'Save a 3D video':'Save a video', wait: 'Making your video', done: 'Your video is ready' }[part];
}
function label() {
  for (const name of Object.keys(picked)) for (const b of $(`video-${name}`).children) b.setAttribute('aria-pressed', b.value === picked[name]);
  $('video-about').textContent = ABOUT[picked.shape];
  $('video-kind').hidden = !!drawing?.volume || picked.show === 'grow';
}
function forget() {
  job?.abort();
  job = null;
  const player = $('video-player');
  player.pause();
  player.removeAttribute('src');
  player.load();
  if (made) URL.revokeObjectURL(made.url);
  made = null;
}

// `drawing` is `{ id, turns, states }`, as it is now. Turns that arrive later are not in the video.
let drawing = null;
export async function openVideo(what) {
  drawing = what;
  const three=!!what.volume
  $('video-show').hidden=three
  if(!$('video-3d')){
    $('video-kind').insertAdjacentHTML('afterend',`<div id="video-3d">
      <div class="choice" role="group" aria-label="3D motion"><button type="button" value="pulse" aria-pressed="true">Animate</button><button type="button" value="spin" aria-pressed="false">Rotate</button><button type="button" value="both" aria-pressed="false">Both</button></div>
      <label hidden id="spin-row">Random direction per shape <input style="width:20px;height:20px;accent-color:#3861dd" type="checkbox" id="spin-each"></label>
      <label>Duration <select id="clip-length"><option value="4">4 seconds</option><option selected value="8">8 seconds</option><option value="12">12 seconds</option></select></label>
      <p class="fine">Starts from your last 3D viewing angle. Silent MP4 at 30 fps.</p></div>`)
    $('video-3d').onclick=e=>{
      if(e.target.tagName==='BUTTON')$('spin-row').hidden=e.target.value==='pulse'
      if(e.target.tagName==='BUTTON')for(const b of $('video-3d').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===e.target))
    }
  }
  $('video-3d').hidden=!three
  label();
  show('pick');
  $('video-make').disabled = true;
  dialog.showModal();
  try {
    const [maker, { lastMotion }] = await Promise.all([import('./film.js'), import('./motion.js')]);
    film = maker;
    own = lastMotion();
    picked.kind = own.mode;
    label();
    if (await film.canFilm()) $('video-make').disabled = false;
    else show('pick', 'This browser cannot make videos. Use Chrome or Edge, or Safari on iOS 16.4 or later.');
  } catch { show('pick', 'The video maker did not load. Check your connection and try again.'); }
}

async function make() {
  const mine = job = new AbortController(), bar = $('video-bar'), { id, turns, states } = drawing, { shape, show: what, kind } = picked;
  bar.value = 0;
  show('wait');
  const awake = await navigator.wakeLock?.request('screen').catch(() => null); // a phone that locks its screen would stop the work
  try {
    const motion = own.mode === kind ? own : { mode: kind, params: { ...KINDS[kind], ...FREE } };
    const movie = await film.makeFilm({volume:drawing.volume,independent:$('spin-each').checked,mode:$('video-3d').querySelector('[aria-pressed=true]').value,seconds:+$('clip-length').value, turns, states, shape, show: what, motion, signal: mine.signal, onProgress: (part) => { bar.value = part; } });
    if (mine.signal.aborted) return;
    const file = new File([movie], `countershape-${id}.mp4`, { type: 'video/mp4' });
    made = { file, url: URL.createObjectURL(file) };
    const player = $('video-player'), shares = Boolean(navigator.canShare?.({ files: [file] }));
    player.src = made.url;
    player.play().catch(() => {});
    $('video-share').hidden = !shares;
    // The share sheet of a phone has both the photo library and Instagram. On a computer a file is what one needs.
    $('video-share').classList.toggle('primary', shares && touch.matches);
    $('video-save').classList.toggle('primary', !shares || !touch.matches);
    $('video-tip').textContent = shares && touch.matches ? 'Tap Share, then pick Instagram, or save the video to your photos and post it from there. It has no sound, so add music in Instagram.'
      : 'Save it, then upload it on instagram.com or send it to your phone. It has no sound, so add music in Instagram.';
    show('done');
    $(shares && touch.matches ? 'video-share' : 'video-save').focus();
  } catch (error) {
    if (!mine.signal.aborted) { console.error(error); show('pick', 'The video could not be made. Keep this page open and in front while it works, and try again.'); }
  } finally { awake?.release().catch(() => {}); }
}

for (const name of Object.keys(picked)) $(`video-${name}`).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { picked[name] = b.value; label(); } });
$('video-make').addEventListener('click', make);
$('video-save').addEventListener('click', () => el('a', { href: made.url, download: made.file.name }).click());
$('video-share').addEventListener('click', () => navigator.share({ files: [made.file] }).catch((error) => { if (error.name !== 'AbortError') $('video-error').textContent = 'Sharing did not work here. Save the video instead.'; }));
$('video-again').addEventListener('click', () => { forget(); show('pick'); });
dialog.querySelectorAll('.shut').forEach((b) => b.addEventListener('click', () => dialog.close()));
$('video-stop').addEventListener('click', () => { forget(); show('pick'); });
dialog.addEventListener('close', forget);
