/* =========================================================================
   Home Dashboard — interaction layer (vanilla JS, no dependencies)
   Implements the "Home Dashboard.dc.html" Claude Design mock:
   tab navigation, room drill-down, toggles, single-select groups,
   media play/pause, thermostat stepper, and a live status-bar clock.
   ========================================================================= */
(function () {
  'use strict';

  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---- bottom-nav tab switching ------------------------------------ */
  const screens = {
    'screen-home': $('#screen-home'),
    'screen-rooms': $('#screen-rooms'),
    'screen-security': $('#screen-security'),
    'screen-profile': $('#screen-profile'),
  };
  const navItems = $$('#bottomnav .nav-item');

  function showScreen(id) {
    Object.entries(screens).forEach(([key, el]) => {
      el.classList.toggle('active', key === id);
    });
    navItems.forEach((it) => it.classList.toggle('active', it.dataset.target === id));
    closeRoom();
    closeHubs();
    // reset scroll of the newly shown screen
    if (screens[id]) screens[id].scrollTop = 0;
  }

  navItems.forEach((it) => {
    it.addEventListener('click', () => showScreen(it.dataset.target));
  });

  /* ---- single-select groups (scenes / filters / segmented / moods) - */
  $$('[data-single]').forEach((group) => {
    const options = $$('button', group);
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn || !options.includes(btn)) return;
      options.forEach((o) => o.classList.toggle('active', o === btn));
      // security: reflect chosen mode in the hero title
      if (group.classList.contains('armseg')) {
        const mode = $('#arm-mode');
        if (mode) mode.textContent = btn.textContent.trim() + ' mode';
      }
    });
  });

  /* ---- toggle tiles (switch + icon state + status text) ------------ */
  $$('[data-toggle-tile]').forEach((tile) => {
    const sw = $('.switch', tile);
    const ic = $('.ic', tile);
    const stat = $('.stat', tile);
    if (!sw) return;
    tile.addEventListener('click', (e) => {
      // let inner links behave; here the whole tile toggles
      if (e.target.closest('a')) return;
      const on = sw.classList.toggle('on');
      if (ic) { ic.classList.toggle('on', on); ic.classList.toggle('off', !on); }
      if (stat && stat.dataset.on) stat.textContent = on ? stat.dataset.on : stat.dataset.off;
    });
  });

  /* ---- standalone switches (if any outside tiles) ------------------ */
  $$('.switch').forEach((sw) => {
    if (sw.closest('[data-toggle-tile]')) return;
    sw.addEventListener('click', () => sw.classList.toggle('on'));
  });

  /* ---- media play / pause ------------------------------------------ */
  $$('[data-media] .playbtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const icon = $('.mi', btn);
      if (!icon) return;
      icon.textContent = icon.textContent.trim() === 'pause' ? 'play_arrow' : 'pause';
    });
  });

  /* ---- thermostat stepper (home climate hero) ---------------------- */
  const setEl = $('#home-set');
  const up = $('#temp-up');
  const down = $('#temp-down');
  function nudge(delta) {
    if (!setEl) return;
    let v = parseInt(setEl.textContent, 10) || 21;
    v = Math.min(30, Math.max(10, v + delta));
    setEl.textContent = v;
  }
  if (up) up.addEventListener('click', () => nudge(1));
  if (down) down.addEventListener('click', () => nudge(-1));

  /* ---- room drill-down --------------------------------------------- */
  const phone = $('.phone');
  const roomScreen = $('#screen-room');
  const roomName = $('#room-name');
  const roomSub = $('#room-sub');
  const roomTag = $('#room-tag');

  function openRoom(name, sub) {
    if (roomName) roomName.textContent = name;
    if (roomSub) roomSub.textContent = sub;
    if (roomTag) roomTag.textContent = name.toLowerCase() + ' — wide shot';
    roomScreen.classList.add('active');
    phone.classList.add('room-open');
    const sc = $('.detail-scroll', roomScreen);
    if (sc) sc.scrollTop = 0;
  }
  function closeRoom() {
    if (roomScreen) roomScreen.classList.remove('active');
    if (phone) phone.classList.remove('room-open');
  }

  $$('.roomcard').forEach((card) => {
    card.addEventListener('click', () => openRoom(card.dataset.room, card.dataset.sub));
  });

  const back = $('#room-back');
  const back2 = $('#room-back-2');
  if (back) back.addEventListener('click', closeRoom);
  if (back2) back2.addEventListener('click', closeRoom);

  /* ---- Connected hubs subpage (slide-in) --------------------------- */
  const hubsScreen = $('#screen-hubs');
  const openHubsBtn = $('#open-hubs');
  const hubsBack = $('#hubs-back');

  function openHubs() {
    if (!hubsScreen) return;
    hubsScreen.classList.add('active');
    hubsScreen.scrollTop = 0;
  }
  function closeHubs() {
    if (hubsScreen) hubsScreen.classList.remove('active');
  }

  if (openHubsBtn) {
    openHubsBtn.addEventListener('click', openHubs);
    openHubsBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHubs(); }
    });
  }
  if (hubsBack) hubsBack.addEventListener('click', closeHubs);

  // Escape closes the room detail overlay or the hubs subpage
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeRoom(); closeHubs(); }
  });
})();
