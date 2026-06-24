/* ===========================================================================
   Home Dashboard — interactions
   Tab navigation, room detail, toggles, segmented/chip selection,
   media play-pause, and a live status-bar clock.
   =========================================================================== */
(() => {
  'use strict';

  const app = document.getElementById('app');
  const screens = Array.from(document.querySelectorAll('.screen'));
  const navItems = Array.from(document.querySelectorAll('.navitem'));

  /* --- screen switching ---------------------------------------------------- */
  // Remembers the last main tab so the room detail's back button can return.
  let lastTab = 'screen-home';

  function showScreen(id, { immersive = false } = {}) {
    screens.forEach((s) => s.classList.toggle('active', s.id === id));
    app.classList.toggle('immersive', immersive);
    // reset scroll position of the screen we just opened
    const el = document.getElementById(id);
    if (el) {
      const scroller = el.classList.contains('room-detail') ? el.querySelector('.scroll') : el;
      if (scroller) scroller.scrollTop = 0;
    }
  }

  function activateTab(id) {
    lastTab = id;
    showScreen(id);
    navItems.forEach((n) => n.classList.toggle('active', n.dataset.target === id));
  }

  navItems.forEach((item) => {
    item.addEventListener('click', () => activateTab(item.dataset.target));
  });

  /* --- room cards -> room detail ------------------------------------------ */
  document.querySelectorAll('.room').forEach((room) => {
    room.addEventListener('click', () => {
      const name = room.dataset.room || 'Room';
      const title = document.getElementById('room-title');
      if (title) title.textContent = name;
      showScreen('screen-room', { immersive: true });
    });
  });

  const backBtn = document.querySelector('[data-back]');
  if (backBtn) backBtn.addEventListener('click', () => activateTab(lastTab));

  /* --- toggle switches ----------------------------------------------------- */
  document.querySelectorAll('.toggle').forEach((t) => {
    t.addEventListener('click', () => t.classList.toggle('on'));
  });

  /* --- single-select groups (chips, segmented controls, moods) ------------- */
  // Any container with [data-group] makes its direct option children
  // mutually exclusive. Works for .chips, .seg and .moods.
  document.querySelectorAll('[data-group]').forEach((group) => {
    const options = Array.from(group.children).filter((c) =>
      c.matches('.chip, .opt, .mood')
    );
    options.forEach((opt) => {
      opt.addEventListener('click', () => {
        options.forEach((o) => {
          o.classList.remove('active', 'selected');
          const tick = o.querySelector('.tick');
          if (tick) tick.remove();
        });
        // moods use .selected + a check tick; everything else uses .active
        if (opt.classList.contains('mood')) {
          opt.classList.add('selected');
          if (!opt.querySelector('.tick')) {
            const tick = document.createElement('div');
            tick.className = 'tick';
            tick.innerHTML = '<span class="icon">check</span>';
            opt.appendChild(tick);
          }
        } else {
          opt.classList.add('active');
        }
      });
    });
  });

  /* --- media play / pause -------------------------------------------------- */
  document.querySelectorAll('[data-media]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const icon = btn.querySelector('.icon');
      if (!icon) return;
      icon.textContent = icon.textContent.trim() === 'pause' ? 'play_arrow' : 'pause';
    });
  });

  /* --- live clock ---------------------------------------------------------- */
  const clock = document.getElementById('clock');
  function tick() {
    if (!clock) return;
    const now = new Date();
    let h = now.getHours();
    const m = String(now.getMinutes()).padStart(2, '0');
    h = h % 12 || 12; // 12-hour clock without AM/PM, matching the mock's "9:41"
    clock.textContent = `${h}:${m}`;
  }
  tick();
  setInterval(tick, 10000);
})();
