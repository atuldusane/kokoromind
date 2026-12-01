/*
 * Meta Pixel events. The base pixel (PageView) is in each page's <head>;
 * this file adds the actions that matter for ads:
 *   InitiateCheckout  a "buy" link to SuperProfile is clicked (with price)
 *   ViewContent       the sample lesson is opened, or the packs are seen
 *   Contact           a WhatsApp, Instagram or email link is clicked
 *   Feedback          (custom) the feedback form is sent, see feedback.js
 * Purchases happen on SuperProfile, so Purchase must be sent from there.
 */
(() => {
  const track = (...args) => { try { if (window.fbq) window.fbq(...args); } catch (e) { /* blocked */ } };
  const PACK = { 'pack-2': 'Starter Pack', 'pack-4': 'Explorer Pack', 'pack-12': 'Full Bundle' };

  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.href;
    if (href.includes('superprofile.bio')) {
      const box = a.closest('[id^="pack-"]');
      const data = { content_name: (box && PACK[box.id]) || a.dataset.pack || 'Course', content_type: 'product' };
      if (a.dataset.value) { data.value = +a.dataset.value; data.currency = a.dataset.currency; }
      track('track', 'InitiateCheckout', data);
    } else if (a.classList.contains('yt-play') || /youtu\.?be/.test(href)) {
      track('track', 'ViewContent', { content_name: 'Sample lesson', content_type: 'video' });
    } else if (/whatsapp\.com|wa\.me/.test(href)) {
      track('track', 'Contact', { channel: 'whatsapp' });
    } else if (href.includes('instagram.com')) {
      track('track', 'Contact', { channel: 'instagram' });
    } else if (href.startsWith('mailto:')) {
      track('track', 'Contact', { channel: 'email' });
    }
  }, true);

  // Packs scrolled into view: a once-per-visit signal of real interest
  const packs = document.querySelector('#pack-2');
  if (packs && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      io.disconnect();
      track('track', 'ViewContent', { content_name: 'Packs', content_type: 'product_group' });
    }, { threshold: 0.5 });
    io.observe(packs);
  }
})();
