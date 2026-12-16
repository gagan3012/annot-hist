// Supabase-only adapter. RRZE uses the same workspace and response contracts over HTTP.
function startCloud(url, key) {
  const client = window.supabase.createClient(url, key, {
    auth: {persistSession: false, detectSessionInUrl: false, autoRefreshToken: true}
  });
  const form = document.getElementById('access-form');
  const msg = document.getElementById('access-status');
  const id = /^#\/a\/([0-9a-f-]{36})$/.exec(location.hash)?.[1];
  const base = location.href.split('#')[0].split('?')[0];
  const link = value => base + '#/a/' + value;
  window.addEventListener('hashchange', () => location.reload());
  if (location.hash && !id) {
    msg.textContent = 'This assignment link is invalid. Ask your organizer for a new link.';
    form.hidden = true;
    return;
  }
  if (id) {
    document.getElementById('access-title').textContent = 'Open assignment';
    document.getElementById('access-help').textContent = 'Enter the password your organizer shared separately. Your saved progress will load automatically.';
    form.elements.email.required = false;
    form.elements.email.disabled = true;
    form.elements.email.parentElement.hidden = true;
    form.elements.password.focus();
    form.querySelector('button').textContent = 'Open assignment';
  }
  async function rpc(op, args = {}, signal) {
    let query = client.rpc('histo_api', {op, args});
    if (signal) query = query.abortSignal(signal);
    const {data, error} = await query;
    if (error) throw Error('Request denied or unavailable');
    return data;
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    msg.textContent = 'Checking access…';
    const password = form.elements.password.value;
    const email = form.elements.email.value.trim();
    const access = id ? {id, password: password.trim()} : {};
    try {
      if (!id) {
        const {error} = await client.auth.signInWithPassword({email, password});
        if (error) throw error;
      }
      const initial = await rpc(id ? 'open' : 'workspace', access);
      const copy = initial.assignment || null;
      const hostedData = {email: copy?.email || email, statePath: '/api/state', state: initial.state,
        revision: initial.revision, assignments: id ? [] : await rpc('list')};
      window.histoCloud = {
        guidelines: initial.guidelines || [], link,
        async signOut() {
          if (!id) await client.auth.signOut({scope:'local'});
          location.reload();
        },
        rotate: value => rpc('rotate', {id:value}),
        backup: () => rpc('backup'),
        async request(path, options = {}) {
          const body = options.body ? JSON.parse(options.body) : {};
          const send = (op, args) => rpc(op, args, options.signal);
          if (path === '/api/state') {
            const progress = copy ? assignmentProgress(copy.passages, p => body.state.readings[p]?.A, copy.workflowDirection) : {};
            const result = await send(id ? 'save' : 'save_workspace', {...access, ...body, finished:progress.finished});
            return Response.json(result, {status: result.revision == null ? 409 : 200});
          }
          if (path === '/api/assignments') {
            return Response.json(options.method === 'POST' ? await send('create', {assignment:body}) : await send('list'));
          }
          const match = /^\/api\/assignments\/([a-f0-9-]+)\/responses$/.exec(path);
          if (match) return Response.json(await send('responses', {id:match[1]}));
          throw Error('Unknown request');
        }
      };
      document.getElementById('hosted-payload').textContent = JSON.stringify(hostedData);
      document.getElementById('assignment-payload').textContent = JSON.stringify(copy);
      form.reset();
      document.getElementById('access').remove();
      document.body.classList.remove('signed-out');
      const script = document.createElement('script');
      script.textContent = document.getElementById('workspace-script').textContent;
      document.body.append(script);
    } catch {
      form.elements.password.value = '';
      msg.textContent = id ? 'Unable to open this assignment. Check the link, password and connection.' :
        'Unable to sign in. Check your organizer account, password and connection.';
      button.disabled = false;
      form.elements.password.focus();
    }
  };
}

function showCloudLink(item, password) {
  const url = cloud.link(item.id);
  const control = password ? `<label class="field">Password · shown once<input readonly id="copy-secret" value="${h(password)}"></label>
    <button type="button" class="outline" id="copy-pass">Copy password</button>` :
    '<p class="hint">Resetting the password invalidates the old password and keeps saved work.</p><button type="button" class="outline" id="rotate-pass">Reset password</button>';
  dialog('Assignment access', `<p>Share the link with ${h(item.email)}. Send the password separately.</p>
    <label class="field">Link<input id="assignment-link" readonly value="${h(url)}"></label>
    <button type="button" class="outline" id="copy-url">Copy link</button>
    ${control}<p class="hint" role="status" id="link-status"></p>`, 'Done', () => {});
  addAssignmentEmail(item, url, true);
  const status = $('link-status');
  const copyField = async input => {
    try { await navigator.clipboard.writeText(input.value); status.textContent = 'Copied'; }
    catch { input.select(); status.textContent = 'Press Ctrl+C or Cmd+C to copy.'; }
  };
  $('copy-url').onclick = () => copyField($('assignment-link'));
  if (password) $('copy-pass').onclick = () => copyField($('copy-secret'));
  else $('rotate-pass').onclick = async event => {
    if (!confirm('Replace the password? Ask the annotator to save first.')) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await cloud.rotate(item.id);
      $('modal').close();
      showCloudLink(item, result.password);
    } catch { status.textContent = 'Unable to reset the password.'; button.disabled = false; }
  };
}

function cloudProfile() {
  $('cloud-signout').onclick = async () => {
    if (hostedDirty || hostedWriteInFlight) {
      $('cloud-status').textContent = 'Wait for pending edits to save before signing out.';
      await flushHostedSave();
      return;
    }
    await cloud.signOut();
  };
  if (!assignment) $('rrze-backup').onclick = async () => {
    const status = $('cloud-status');
    if (hostedDirty || hostedWriteInFlight) { status.textContent = 'Wait for pending saves to finish.'; return; }
    status.textContent = 'Preparing private backup…';
    try {
      const backup = await cloud.backup();
      downloadFile(new Blob([JSON.stringify(backup)], {type:'application/json'}), 'histobias.rrze.json');
      status.textContent = 'Store this private file securely. It contains all assignments and drafts.';
    } catch { status.textContent = 'Download failed. Check your connection.'; }
  };
}
