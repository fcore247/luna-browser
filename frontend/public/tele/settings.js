(() => {
  'use strict';

  const query = (selector) => document.querySelector(selector);
  const hostWindow = window.parent === window ? window : window.parent;
  const getBackend = () => hostWindow.go?.main?.StudioBackend;
  const nativeHost = !!hostWindow.chrome?.webview || !!hostWindow.webkit?.messageHandlers?.external;
  const storageKey = 'opennava-settings-v1';
  const pages = ['overview', 'appearance', 'controls', 'devices', 'editor'];
  const accents = { lavender: '#e8d9fb', mint: '#a5e8ce', blue: '#9dcfff' };
  const defaults = {
    version: 1,
    revision: 0,
    accent: 'lavender',
    labelSize: 28,
    backgroundDim: 0,
    snap: 0,
    keyboardStep: 1,
    reduceMotion: false,
    showGuides: false,
  };
  const fields = [
    'accent',
    'labelSize',
    'backgroundDim',
    'snap',
    'keyboardStep',
    'reduceMotion',
    'showGuides',
  ];
  const preview = query('#appearance-preview');
  const sourceScene = query('.scene');
  const saveStatus = query('#settings-save-status');
  let saved;
  let values;
  let dirty = false;
  let saving = false;
  let polling = false;
  let ready = false;
  let serial = 0;
  let currentPage = 'overview';
  let previewFrame = 0;
  let refreshTimer;

  function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  }

  function validated(value) {
    if (
      !value ||
      value.version !== 1 ||
      !Number.isSafeInteger(value.revision) ||
      value.revision < 0 ||
      !Object.hasOwn(accents, value.accent) ||
      ![24, 28, 32].includes(value.labelSize) ||
      !Number.isInteger(value.backgroundDim) ||
      value.backgroundDim < 0 ||
      value.backgroundDim > 40 ||
      ![0, 8, 16].includes(value.snap) ||
      ![1, 8, 16].includes(value.keyboardStep) ||
      typeof value.reduceMotion !== 'boolean' ||
      typeof value.showGuides !== 'boolean'
    ) {
      throw Error(
        'Die gespeicherten Nava-Einstellungen sind ungültig oder benötigen eine neuere Luna-Version.',
      );
    }
    return Object.fromEntries(Object.keys(defaults).map((field) => [field, value[field]]));
  }

  async function loadSettings() {
    const backend = getBackend();
    if (backend) return validated(await backend.GetSettings());
    if (nativeHost) throw Error('Der lokale Nava-Datenspeicher ist noch nicht erreichbar.');
    const raw = localStorage.getItem(storageKey);
    return validated(raw ? JSON.parse(raw) : defaults);
  }

  const allow = query('#allow');
  async function loadPermission() {
    const backend = getBackend();
    if (!backend?.AgentAllowed || !backend.SetAgentAllowed) return;
    try {
      allow.checked = await backend.AgentAllowed();
      allow.disabled = false;
    } catch (error) {
      saveStatus.textContent = 'MCP-Freigabe konnte nicht geladen werden. ' + errorMessage(error);
    }
  }
  allow.addEventListener('change', async () => {
    const requested = allow.checked;
    allow.disabled = true;
    try {
      await getBackend().SetAgentAllowed(requested);
      saveStatus.textContent = requested ? 'Lokale MCP-Änderungen erlaubt' : 'Lokale MCP-Änderungen gesperrt';
    } catch (error) {
      allow.checked = !requested;
      saveStatus.textContent = 'MCP-Freigabe konnte nicht geändert werden. ' + errorMessage(error);
    } finally {
      allow.disabled = false;
    }
  });

  function updateOverview() {
    const draft = window.navaEditor?.getDraft();
    query('#overview-elements').textContent = draft ? String(draft.items.length) : '—';
    query('#overview-revision').textContent = draft ? String(draft.revision) : '—';
  }

  function scalePreview() {
    const clone = preview.firstElementChild;
    if (clone) clone.style.transform = 'scale(' + preview.clientWidth / 1280 + ')';
  }

  function renderPreview() {
    previewFrame = 0;
    if (!ready || currentPage !== 'appearance') return;
    const clone = sourceScene.cloneNode(true);
    clone.className = 'mini-scene native-preview';
    clone.removeAttribute('id');
    clone.removeAttribute('data-guides');
    clone.removeAttribute('aria-label');
    clone.setAttribute('aria-hidden', 'true');
    clone.inert = true;
    for (const handle of clone.querySelectorAll('.handle')) handle.remove();
    for (const node of [clone, ...clone.querySelectorAll('*')]) {
      node.removeAttribute('id');
      node.removeAttribute('tabindex');
      node.removeAttribute('data-selected');
    }
    clone.querySelector('.tile')?.setAttribute('data-selected', 'true');
    preview.replaceChildren(clone);
    scalePreview();
  }

  function queuePreview() {
    if (ready && currentPage === 'appearance' && !previewFrame) {
      previewFrame = requestAnimationFrame(renderPreview);
    }
  }

  function applyPreview() {
    const root = document.documentElement;
    root.style.setProperty('--nava-accent', accents[values.accent]);
    root.style.setProperty('--nava-label-size', values.labelSize + 'px');
    root.style.setProperty('--nava-background-dim', String(values.backgroundDim / 100));
    root.style.setProperty('--nava-grid-size', (values.snap || 16) + 'px');
    document.body.dataset.reduceMotion = String(values.reduceMotion);
    sourceScene.dataset.guides = String(values.showGuides);
    window.navaEditor.applySettings({ ...values });
    queuePreview();
  }

  function populate() {
    for (const field of fields) {
      const input = query('#settings-' + field);
      if (input.type === 'checkbox') input.checked = values[field];
      else input.value = String(values[field]);
    }
  }

  function adopt(settings) {
    saved = validated(settings);
    values = { ...saved };
    dirty = false;
    populate();
    applyPreview();
  }

  function readForm() {
    const next = { ...values };
    for (const field of fields) {
      const input = query('#settings-' + field);
      next[field] =
        input.type === 'checkbox'
          ? input.checked
          : field === 'accent'
            ? input.value
            : Number(input.value);
    }
    return validated(next);
  }

  function setSaving(on) {
    saving = on;
    for (const control of document.querySelectorAll(
      'form[data-settings-form] input, form[data-settings-form] select, form[data-settings-form] button',
    )) {
      control.disabled = on;
    }
    for (const form of document.querySelectorAll('form[data-settings-form]'))
      form.setAttribute('aria-busy', String(on));
  }

  async function save(event) {
    event.preventDefault();
    if (!ready || saving) return;
    serial++;
    setSaving(true);
    saveStatus.textContent = 'Einstellungen werden gespeichert …';
    try {
      const update = readForm();
      const backend = getBackend();
      let result;
      if (backend) {
        result = await backend.SaveSettings(saved.revision, { ...update });
      } else {
        if (nativeHost) throw Error('Der lokale Nava-Datenspeicher ist nicht erreichbar.');
        const raw = localStorage.getItem(storageKey);
        const current = validated(raw ? JSON.parse(raw) : defaults);
        if (current.revision !== saved.revision) throw Error('Nava-Einstellungsrevision veraltet.');
        if (saved.revision >= Number.MAX_SAFE_INTEGER)
          throw Error('Die Einstellungsrevision kann nicht weiter erhöht werden.');
        result = { ...update, revision: saved.revision + 1 };
        localStorage.setItem(storageKey, JSON.stringify(result));
      }
      adopt(result);
      saveStatus.textContent = 'Einstellungen gespeichert · Revision ' + saved.revision;
    } catch (error) {
      if (/veraltet|stale|conflict/i.test(errorMessage(error))) {
        try {
          adopt(await loadSettings());
          saveStatus.textContent =
            'Die Einstellungen wurden zwischenzeitlich geändert. Aktueller Stand geladen · Revision ' +
            saved.revision;
        } catch (reloadError) {
          saveStatus.textContent =
            'Aktueller Stand konnte nicht geladen werden. ' + errorMessage(reloadError);
        }
      } else {
        saveStatus.textContent = 'Speichern fehlgeschlagen. ' + errorMessage(error);
      }
    } finally {
      setSaving(false);
    }
  }

  async function refresh() {
    if (!ready || !getBackend() || dirty || saving || polling) return;
    polling = true;
    const generation = serial;
    const revision = saved.revision;
    try {
      const next = validated(await getBackend().GetSettings());
      if (
        generation === serial &&
        !dirty &&
        !saving &&
        saved.revision === revision &&
        next.revision > revision
      ) {
        adopt(next);
        saveStatus.textContent = 'Einstellungen aktualisiert · Revision ' + next.revision;
      }
    } catch (error) {
      if (generation === serial && !dirty && !saving)
        saveStatus.textContent =
          'Einstellungen konnten nicht aktualisiert werden. ' + errorMessage(error);
    } finally {
      polling = false;
    }
  }

  function open(page, focusHeading = false) {
    if (!pages.includes(page)) return;
    currentPage = page;
    if (!ready) return;
    document.body.dataset.page = page;
    for (const name of pages) query('#page-' + name).hidden = name !== page;
    for (const button of document.querySelectorAll('.settings-nav [data-page-target]')) {
      if (button.dataset.pageTarget === page) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (page === 'appearance') queuePreview();
    else {
      if (previewFrame) cancelAnimationFrame(previewFrame);
      previewFrame = 0;
      preview.replaceChildren();
    }
    if (focusHeading) {
      const heading = query('#page-' + page + ' h2');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    updateOverview();
  }
  window.navaSettings = { open };

  for (const button of document.querySelectorAll('[data-page-target]')) {
    button.addEventListener('click', () => open(button.dataset.pageTarget, true));
  }
  for (const form of document.querySelectorAll('form[data-settings-form]')) {
    form.addEventListener('submit', save);
    form.addEventListener('input', () => {
      if (!ready || saving) return;
      serial++;
      try {
        values = readForm();
        dirty = true;
        applyPreview();
        saveStatus.textContent = 'Nicht gespeichert';
      } catch (error) {
        saveStatus.textContent = errorMessage(error);
      }
    });
  }
  query('#settings-reset').addEventListener('click', () => {
    if (!ready || saving) return;
    serial++;
    values = { ...defaults, revision: saved.revision };
    dirty = true;
    populate();
    applyPreview();
    saveStatus.textContent = 'Standardwerte in der Vorschau · Noch speichern';
  });
  query('#settings-retry').addEventListener('click', () => location.reload());
  window.addEventListener('nava:draft-changed', () => {
    updateOverview();
    queuePreview();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey || !ready || getBackend() || dirty || saving) return;
    try {
      const next = validated(event.newValue ? JSON.parse(event.newValue) : defaults);
      if (next.revision > saved.revision) {
        serial++;
        adopt(next);
        saveStatus.textContent = 'Einstellungen aktualisiert · Revision ' + next.revision;
      }
    } catch (error) {
      saveStatus.textContent = errorMessage(error);
    }
  });
  const resizeObserver = new ResizeObserver(scalePreview);
  resizeObserver.observe(preview);
  const imageObserver = new MutationObserver(queuePreview);
  imageObserver.observe(sourceScene, { subtree: true, attributes: true, attributeFilter: ['src'] });
  window.addEventListener(
    'pagehide',
    () => {
      clearInterval(refreshTimer);
      cancelAnimationFrame(previewFrame);
      resizeObserver.disconnect();
      imageObserver.disconnect();
    },
    { once: true },
  );

  async function init() {
    if (!window.navaEditor?.ready) throw Error('Der Layout-Editor konnte nicht gestartet werden.');
    const artwork = ['background.png', 'ocean.jpg', 'forest.jpg', 'mountains.jpg', 'ard-logo.png', 'zdf-logo.png', 'arte-logo.png'];
    const [settings] = await Promise.all([
      loadSettings().then((settings) => {
        // Respect the local motion preference even while the TV is still responding.
        document.body.dataset.reduceMotion = String(settings.reduceMotion);
        return settings;
      }),
      window.navaEditor.ready.then(() => {
        query('#loading-message').textContent = 'Vorschau wird vorbereitet …';
      }),
      loadPermission(),
      ...artwork.map(async (asset) => {
        const image = new Image();
        image.src = asset;
        await image.decode();
      }),
      document.fonts.load('13px Manrope'),
    ]);
    adopt(settings);
    ready = true;
    open(currentPage);
    query('#settings-loading').hidden = true;
    // Reuse the same scene inside the editor for later TV requests.
    query('#studio-loader').append(query('.tv-loader'));
    query('.settings-header').hidden = false;
    query('#settings-shell').hidden = false;
    refreshTimer = setInterval(refresh, 900);
  }
  init().catch((error) => {
    query('#settings-shell').hidden = true;
    query('#settings-loading').classList.add('has-error');
    query('#loading-message').hidden = true;
    query('#loading-error').textContent = 'NavaSettings konnte nicht geladen werden. ' + errorMessage(error);
    query('#loading-error').hidden = false;
    query('#settings-retry').hidden = false;
  });
})();
