const $ = (id) => document.getElementById(id);

function showSignin(cfg, state) {
  $('signin').style.display = 'block';
  $('next').style.display = 'block';
  $('googleBox').style.display = cfg && cfg.google ? 'block' : 'none';
  if (state && state.auth === 'google' && state.googleEmail) {
    $('googleMsg').textContent = 'Signed in as ' + state.googleEmail;
    $('googleMsg').className = 'small done';
  }
}

$('server').addEventListener('input', () => { $('serverMsg').textContent = ''; });

$('save').addEventListener('click', async () => {
  const btn = $('save');
  btn.disabled = true;
  $('serverMsg').textContent = 'Checking…';
  $('serverMsg').className = 'small muted';
  const r = await MT.send({ type: 'setServer', server: $('server').value });
  btn.disabled = false;
  if (!r || !r.ok) {
    $('serverMsg').textContent = (r && r.error) || 'Something went wrong.';
    $('serverMsg').className = 'small err';
    return;
  }
  $('serverMsg').textContent = 'Connected';
  $('serverMsg').className = 'small done';
  showSignin(r.config, await MT.send({ type: 'state' }));
});

$('google').addEventListener('click', async () => {
  $('googleMsg').textContent = 'Opening Google…';
  $('googleMsg').className = 'small muted';
  const r = await MT.send({ type: 'googleSignIn' });
  if (!r || !r.ok) {
    $('googleMsg').textContent = (r && r.error) || 'Sign-in failed.';
    $('googleMsg').className = 'small err';
    return;
  }
  $('googleMsg').textContent = 'Signed in' + (r.email ? ' as ' + r.email : '');
  $('googleMsg').className = 'small done';
});

(async () => {
  try { $('redirectUrl').textContent = chrome.identity.getRedirectURL() + '**'; } catch {}
  const s = await MT.send({ type: 'state' });
  if (s && s.server) {
    $('server').value = s.server;
    $('serverMsg').textContent = 'Connected';
    $('serverMsg').className = 'small done';
    showSignin(await MT.send({ type: 'config' }), s);
  }
})();
