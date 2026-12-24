const QUEUE_KEY = 'whatscrmQueue';
const STATUS_KEY = 'whatscrmStatus';
const LOG_KEY = 'whatscrmLogs';
const ALARM_NAME = 'whatscrm-next-message';
const SCHEDULE_ALARM = 'whatscrm-scheduled-start';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'START_QUEUE') {
    startQueue(message).then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'RESUME_QUEUE') {
    resumeQueue(message).then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'PROCESS_NEXT') {
    chrome.alarms.clear(ALARM_NAME).then(() => processNextMessage());
    return;
  }
  if (message?.type === 'STOP_QUEUE') {
    stopQueue().then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'GET_STATUS') {
    chrome.storage.local.get([QUEUE_KEY, STATUS_KEY]).then(data => {
      sendResponse({ ok: true, queue: data[QUEUE_KEY] || null, status: data[STATUS_KEY] || 'Ready' });
    });
    return true;
  }
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) processNextMessage();
  if (alarm.name === SCHEDULE_ALARM) startScheduledQueue();
});

async function startScheduledQueue() {
  const data = await chrome.storage.local.get(QUEUE_KEY);
  const queue = data[QUEUE_KEY];
  if (!queue || !queue.scheduled || queue.running) return;
  queue.scheduled = false; queue.running = true;
  await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: 'Jadwal tiba. Memulai pengiriman…' });
  await addLog('INFO', 'Jadwal pengiriman dimulai otomatis.');
  await processNextMessage();
}

async function startQueue(message) {
  const contacts = Array.isArray(message.contacts) ? message.contacts : [];
  const template = String(message.template || '').trim();
  const intervalMode = message.intervalMode === 'fixed' ? 'fixed' : 'random';
  const minInterval = intervalMode === 'fixed' ? Math.max(1, Number(message.interval) || 30) : Math.max(1, Number(message.minInterval) || 5);
  const maxInterval = intervalMode === 'fixed' ? minInterval : Math.max(1, Number(message.maxInterval) || 30);
  if (maxInterval < minInterval) throw new Error('Batas maksimum interval harus sama atau lebih besar dari batas minimum.');
  const interval = maxInterval;
  if (!contacts.length) throw new Error('No contacts loaded.');
  if (!template) throw new Error('Enter a message template first.');

  const scheduledAt = Number(message.scheduledAt) || null;
  if (scheduledAt && scheduledAt <= Date.now()) throw new Error('Jadwal harus berada di waktu mendatang.');
  const queue = {
    contacts, template, interval, intervalMode, minInterval, maxInterval, index: 0,
    tabId: null, running: !scheduledAt, scheduled: Boolean(scheduledAt),
    errorAction: message.errorAction === 'skip' ? 'skip' : 'pause',
    image: message.image && typeof message.image.dataUrl === 'string' ? message.image : null
  };
  await chrome.alarms.clear(ALARM_NAME); await chrome.alarms.clear(SCHEDULE_ALARM);
  await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: scheduledAt ? 'Pengiriman dijadwalkan pada ' + new Date(scheduledAt).toLocaleString() : 'Starting…' });
  await addLog('INFO', scheduledAt ? 'Antrean ' + contacts.length + ' kontak dijadwalkan pada ' + new Date(scheduledAt).toLocaleString() + '.' : 'Antrean dimulai: ' + contacts.length + ' kontak. ' + intervalDescription(queue) + '.');
  if (scheduledAt) await chrome.alarms.create(SCHEDULE_ALARM, { when: scheduledAt });
  else await processNextMessage();
  return { ok: true };
}

async function resumeQueue(settings = {}) {
  const data = await chrome.storage.local.get(QUEUE_KEY);
  const queue = data[QUEUE_KEY];
  if (!queue || queue.index >= queue.contacts.length) {
    throw new Error('Tidak ada antrean yang bisa dilanjutkan. Masukkan kontak lalu mulai lagi.');
  }
  if (settings.intervalMode === 'fixed') {
    queue.intervalMode = 'fixed';
    queue.minInterval = Math.max(1, Number(settings.interval) || 30);
    queue.maxInterval = queue.minInterval;
  } else if (settings.intervalMode === 'random') {
    const min = Math.max(1, Number(settings.minInterval) || 5);
    const max = Math.max(1, Number(settings.maxInterval) || 30);
    if (max < min) throw new Error('Batas maksimum interval harus sama atau lebih besar dari batas minimum.');
    queue.intervalMode = 'random';
    queue.minInterval = min;
    queue.maxInterval = max;
  }
  queue.interval = queue.maxInterval || queue.interval || 30;
  if (settings.errorAction === 'pause' || settings.errorAction === 'skip') queue.errorAction = settings.errorAction;
  await chrome.alarms.clear(SCHEDULE_ALARM);
  queue.scheduled = false; queue.running = true;
  if (queue.errorAction === 'skip' && queue.failedContactIndex === queue.index) {
    const failedContact = queue.contacts[queue.index];
    delete queue.failedContactIndex;
    delete queue.failureReason;
    await chrome.storage.local.set({ [QUEUE_KEY]: queue });
    await addLog('INFO', 'Kontak gagal sebelumnya dilewati sesuai pengaturan: ' + (failedContact ? failedContact.name || failedContact.phone : 'kontak') + '.');
    await advance(queue, 'Kontak gagal sebelumnya dilewati.');
    return { ok: true };
  }
  await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: 'Melanjutkan antrean… ' + intervalDescription(queue) + '.' });
  await addLog('INFO', 'Antrean dilanjutkan. ' + intervalDescription(queue) + '.');
  await chrome.alarms.clear(ALARM_NAME);
  await processNextMessage();
  return { ok: true };
}

async function stopQueue() {
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.clear(SCHEDULE_ALARM);
  const data = await chrome.storage.local.get(QUEUE_KEY);
  const queue = data[QUEUE_KEY];
  if (queue) {
    queue.running = false; queue.scheduled = false;
    await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: 'Antrean dijeda.' });
    await addLog('INFO', 'Antrean dijeda oleh pengguna.');
  } else {
    await chrome.storage.local.set({ [STATUS_KEY]: 'Ready' });
  }
  return { ok: true };
}

async function processNextMessage() {
  const data = await chrome.storage.local.get(QUEUE_KEY);
  const queue = data[QUEUE_KEY];
  if (!queue?.running) return;

  if (queue.index >= queue.contacts.length) {
    queue.running = false;
    await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: 'Completed all contacts.' });
    await addLog('INFO', 'Semua kontak dalam antrean selesai diproses.');
    return;
  }

  const contact = queue.contacts[queue.index];
  const phone = String(contact.phone || '').replace(/[^0-9]/g, '');
  if (phone.length < 8) {
    await handleFailure(queue, contact, 'Nomor WhatsApp tidak valid: ' + phone + '.');
    return;
  }

  const values = {
    sapaan: String(contact.salutation || ''),
    nama: String(contact.name || ''),
    wa: phone
  };
  let message = queue.template;
  const aliases = {
    sapaan: ['[Sapaan]', '[SAPAAN]', '{{sapaan}}'],
    nama: ['[Nama]', '[NAMA]', '{{nama}}'],
    wa: ['[WA]', '[Wa]', '{{wa}}']
  };
  for (const [key, tokens] of Object.entries(aliases)) {
    for (const token of tokens) message = message.replaceAll(token, values[key]);
  }

  try {
    const url = 'https://web.whatsapp.com/send?phone=' + phone + '&text=' + encodeURIComponent(message);
    let tab;
    if (queue.tabId) {
      try { tab = await chrome.tabs.get(queue.tabId); } catch (_) { tab = null; }
    }
    if (tab) {
      await chrome.tabs.update(tab.id, { url, active: true });
    } else {
      tab = await chrome.tabs.create({ url, active: true });
      queue.tabId = tab.id;
      await chrome.storage.local.set({ [QUEUE_KEY]: queue });
    }

    await waitForTab(tab.id);
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [message, queue.image || null],
      func: async (expectedMessage, imageAttachment) => {
        const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();
        function visible(node) {
          if (!node || !node.isConnected) return false;
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
        }
        const expected = normalize(expectedMessage);
        const deadline = Date.now() + 60000;

        while (Date.now() < deadline) {
          const bodyText = document.body?.innerText || '';
          if (/phone number shared via url is invalid|invalid phone number|nomor telepon.*tidak valid/i.test(bodyText)) {
            return { sent: false, reason: 'Nomor tidak terdaftar atau tidak valid di WhatsApp.' };
          }

          const composer = document.querySelector(
            'footer [contenteditable="true"][role="textbox"], footer [contenteditable="true"][data-tab], [data-testid="conversation-compose-box-input"]'
          );
          const currentText = normalize(composer?.innerText || composer?.textContent || '');
          const sendIcon = document.querySelector(
            'footer button[aria-label="Send"], footer button[aria-label="Kirim"], footer button[title="Send"], footer button[title="Kirim"], footer button[data-testid="compose-btn-send"], footer [role="button"][aria-label="Send"], footer [role="button"][aria-label="Kirim"], footer [data-icon="send"]'
          );
          const sendButton = sendIcon?.matches('button,[role="button"]')
            ? sendIcon
            : sendIcon?.closest('button,[role="button"]');

          if (composer && expected && currentText.includes(expected) && sendButton && !sendButton.disabled) {
            if (imageAttachment?.dataUrl) {
              try {
                // Force the normal "Photos & videos" attachment flow. Reusing the first
                // image input can select WhatsApp's sticker editor input instead.
                const attachCandidates = Array.from(document.querySelectorAll(
                  'footer button, footer [role="button"], footer [data-testid], footer [data-icon]'
                ));
                const attach = attachCandidates.find(node => {
                  const label = [
                    node.getAttribute('aria-label'), node.getAttribute('title'),
                    node.getAttribute('data-testid'), node.getAttribute('data-icon')
                  ].filter(Boolean).join(' ').toLowerCase();
                  return /attach|lampir|plus/.test(label) && visible(node);
                });
                if (attach) (attach.matches('button,[role="button"]') ? attach : attach.closest('button,[role="button"]'))?.click();
                else {
                  const plus = document.querySelector('footer [data-icon="plus"]');
                  (plus?.closest('button,[role="button"]') || plus)?.click();
                }
                await new Promise(resolve => setTimeout(resolve, 500));

                const photoMenuItem = Array.from(document.querySelectorAll(
                  '[role="menuitem"], [role="button"], button, [data-testid]'
                )).find(node => {
                  const text = normalize([
                    node.innerText, node.textContent, node.getAttribute('aria-label'),
                    node.getAttribute('title'), node.getAttribute('data-testid')
                  ].filter(Boolean).join(' ')).toLowerCase();
                  return visible(node) &&
                    /(photos?\s*(and|&)\s*videos?|foto\s*(dan|&)\s*video)/i.test(text) &&
                    !/sticker|stiker/.test(text);
                });
                if (!photoMenuItem) {
                  return { sent: false, reason: 'Menu Foto & Video WhatsApp tidak ditemukan. Proses dihentikan agar gambar tidak masuk ke editor stiker.' };
                }
                (photoMenuItem.matches('button,[role="button"]') ? photoMenuItem : photoMenuItem.closest('button,[role="button"]') || photoMenuItem).click();
                await new Promise(resolve => setTimeout(resolve, 700));

                // Photo/video inputs accept video as well as images. Sticker inputs are
                // commonly image-only (often image/webp), so never use those here.
                const imageInput = Array.from(document.querySelectorAll('input[type="file"]'))
                  .find(input => {
                    const accept = (input.getAttribute('accept') || '').toLowerCase().replace(/\\s/g, '');
                    const marker = [
                      input.getAttribute('data-testid'), input.getAttribute('name'),
                      input.getAttribute('aria-label'), input.getAttribute('title')
                    ].filter(Boolean).join(' ').toLowerCase();
                    return accept.includes('image/') && accept.includes('video/') &&
                      !/sticker|stiker/.test(marker);
                  });
                if (!imageInput) {
                  const inputs = Array.from(document.querySelectorAll('input[type="file"]')).map(input =>
                    (input.getAttribute('accept') || '(accept kosong)').slice(0, 100)
                  );
                  return { sent: false, reason: 'Input Foto & Video tidak ditemukan. Input yang tersedia: ' + (inputs.join(' | ') || 'tidak ada') + '. Lampiran tidak dikirim agar tidak menjadi stiker.' };
                }

                const previousBlobImages = new Set(Array.from(document.images).map(img => img.src));
                const blob = await (await fetch(imageAttachment.dataUrl)).blob();
                const file = new File([blob], imageAttachment.name || 'wa-blast-image', { type: imageAttachment.type || blob.type });
                const transfer = new DataTransfer();
                transfer.items.add(file);
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
                if (setter) setter.call(imageInput, transfer.files);
                else imageInput.files = transfer.files;
                imageInput.dispatchEvent(new Event('input', { bubbles: true }));
                imageInput.dispatchEvent(new Event('change', { bubbles: true }));

                // Do not mistake the normal chat composer send button for the media-preview button.
                // Wait until WhatsApp actually renders the selected image in its preview.
                let previewImage = null;
                const previewDeadline = Date.now() + 15000;
                while (Date.now() < previewDeadline && !previewImage) {
                  previewImage = Array.from(document.images).find(img => {
                    const rect = img.getBoundingClientRect();
                    return rect.width > 40 && rect.height > 40 &&
                      (img.src.startsWith('blob:') || img.src.startsWith('data:')) &&
                      !previousBlobImages.has(img.src) && img.complete;
                  }) || null;
                  if (!previewImage) await new Promise(resolve => setTimeout(resolve, 300));
                }
                if (!previewImage) {
                  return { sent: false, reason: 'Gambar dipilih, tetapi pratinjau gambar WhatsApp tidak muncul. Lampiran belum dikirim.' };
                }

                        const findPreviewRoot = () => {
                  const dialog = previewImage.closest('[role="dialog"]');
                  if (dialog) return dialog;
                  const mediaRegion = previewImage.closest('[data-testid*="media"], [data-testid*="preview"]');
                  if (mediaRegion) return mediaRegion;
                  let node = previewImage.parentElement;
                  for (let depth = 0; node && depth < 9; depth++, node = node.parentElement) {
                    if (node.querySelector('button[aria-label*="Send"], button[aria-label*="Kirim"], [data-testid*="send"]')) return node;
                  }
                  return null;
                };
                const previewRoot = findPreviewRoot();
                if (!previewRoot) {
                  return { sent: false, reason: 'Pratinjau gambar muncul, tetapi area kontrol lampiran tidak ditemukan. Gambar belum dikirim.' };
                }

                const caption = Array.from(previewRoot.querySelectorAll('[contenteditable="true"]'))
                  .find(node => visible(node) && !node.closest('footer'));
                if (caption && expectedMessage) {
                  caption.focus();
                  document.execCommand('insertText', false, expectedMessage);
                  caption.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: expectedMessage }));
                }

                const findMediaSendButton = () => {
                  // WhatsApp Web changes the preview markup frequently. Search the preview
                  // first, then the visible overlay controls (the send icon may sit outside
                  // the image's immediate dialog subtree).
                  const collect = root => Array.from(root.querySelectorAll(
                    'button, [role="button"], [data-testid*="send"], [data-icon*="send"], [aria-label*="send" i], [aria-label*="kirim" i], [title*="send" i], [title*="kirim" i]'
                  ));
                  const candidates = [...new Set([...collect(previewRoot), ...collect(document)])];
                  const matches = candidates.map(node => {
                    const iconNode = node.matches('[data-icon]') ? node : node.querySelector('[data-icon]');
                    const label = [
                      node.getAttribute('aria-label'), node.getAttribute('title'),
                      node.getAttribute('data-testid'), node.getAttribute('data-icon'),
                      node.innerText, node.textContent,
                      iconNode?.getAttribute('data-icon'),
                      node.querySelector('svg[aria-label]')?.getAttribute('aria-label')
                    ].filter(Boolean).join(' ').toLowerCase();
                    const button = node.matches('button,[role="button"]') ? node : node.closest('button,[role="button"]');
                    if (!button || button.disabled || !visible(button) || !/send|kirim|send-button|wds-ic-send/.test(label)) return null;
                    // Ignore the regular chat composer control unless it belongs to the
                    // active media preview/dialog.
                    const inPreview = previewRoot.contains(button) ||
                      Boolean(button.closest('[role="dialog"], [data-testid*="media"], [data-testid*="preview"]'));
                    if (!inPreview && button.closest('footer')) return null;
                    return button;
                  }).filter(Boolean);
                  return [...new Set(matches)].sort((a, b) => {
                    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                    const za = Number.parseInt(getComputedStyle(a).zIndex, 10) || 0;
                    const zb = Number.parseInt(getComputedStyle(b).zIndex, 10) || 0;
                    return (zb - za) || (rb.bottom - ra.bottom) || (rb.right - ra.right);
                  })[0] || null;
                };

                let mediaButton = null;
                const sendDeadline = Date.now() + 12000;
                while (Date.now() < sendDeadline && !mediaButton) {
                  mediaButton = findMediaSendButton();
                  if (!mediaButton) await new Promise(resolve => setTimeout(resolve, 300));
                }
                if (!mediaButton) {
                  const visibleLabels = Array.from(previewRoot.querySelectorAll('button,[role="button"]'))
                    .filter(visible)
                    .map(node => node.getAttribute('aria-label') || node.getAttribute('title') || node.getAttribute('data-testid') || '')
                    .filter(Boolean).slice(-10);
                  return { sent: false, reason: 'Pratinjau gambar terbuka tetapi tombol kirim lampiran tidak ditemukan. Kontrol: ' + (visibleLabels.join(', ') || 'tanpa label') + '. Gambar belum dikirim.' };
                }
                mediaButton.click();
                await new Promise(resolve => setTimeout(resolve, 900));
                return { sent: true, reason: 'Perintah kirim lampiran gambar dijalankan dari pratinjau.' };
              } catch (attachmentError) { return { sent: false, reason: 'Gagal menyiapkan lampiran gambar: ' + attachmentError.message }; }
            }
            sendButton.click();
            return { sent: true, reason: 'Perintah pengiriman dijalankan.' };
          }
          await new Promise(resolve => setTimeout(resolve, 700));
        }

        return {
          sent: false,
          reason: 'Pesan belum muncul di kotak chat atau tombol Kirim tidak ditemukan. Pastikan WhatsApp Web sudah login dan chat terbuka.'
        };
      }
    });

    const result = results?.[0]?.result;
    if (result?.sent) {
      await addLog('SENT', 'Pengiriman diproses untuk ' + (contact.name || phone) + ' (' + phone + ').');
      await advance(queue, 'Perintah kirim dijalankan untuk ' + (contact.name || phone) + ' (' + (queue.index + 1) + '/' + queue.contacts.length + ').');
    } else {
      await handleFailure(queue, contact, result?.reason || 'WhatsApp tidak siap.');
    }
  } catch (error) {
    await handleFailure(queue, contact, error.message);
  }
}

async function handleFailure(queue, contact, reason) {
  await chrome.alarms.clear(ALARM_NAME);
  await addLog('ERROR', 'Gagal memproses ' + (contact.name || contact.phone) + ': ' + reason);
  if (queue.errorAction === 'skip') {
    delete queue.failedContactIndex;
    delete queue.failureReason;
    await advance(queue, 'Kontak ' + (contact.name || contact.phone) + ' gagal dan dilewati.');
    return;
  }
  queue.running = false;
  queue.failedContactIndex = queue.index;
  queue.failureReason = reason;
  await chrome.storage.local.set({
    [QUEUE_KEY]: queue,
    [STATUS_KEY]: 'Antrean dijeda pada ' + (contact.name || contact.phone) + ': ' + reason + ' Perbaiki masalahnya lalu klik Lanjutkan Antrean.'
  });
}

function intervalDescription(queue) {
  return queue.intervalMode === 'fixed'
    ? 'Interval tetap setiap ' + (queue.minInterval || queue.interval) + ' detik'
    : 'Interval acak ' + (queue.minInterval || 5) + '–' + (queue.maxInterval || queue.interval || 30) + ' detik';
}

async function addLog(type, message) {
  const data = await chrome.storage.local.get(LOG_KEY);
  const logs = Array.isArray(data[LOG_KEY]) ? data[LOG_KEY] : [];
  logs.unshift({ type, message, time: new Date().toISOString() });
  await chrome.storage.local.set({ [LOG_KEY]: logs.slice(0, 500) });
}

async function advance(queue, status) {
  queue.index += 1;
  if (queue.index >= queue.contacts.length) {
    queue.running = false;
    await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: status + ' Antrean selesai.' });
    return;
  }
  const minDelay = Math.max(1, Number(queue.minInterval) || 5);
  const maxDelay = Math.max(minDelay, Number(queue.maxInterval || queue.interval) || 30);
  const delaySeconds = queue.intervalMode === 'fixed'
    ? minDelay
    : Math.floor(minDelay + Math.random() * (maxDelay - minDelay + 1));
  queue.nextDelaySeconds = delaySeconds;
  const delayDescription = queue.intervalMode === 'fixed' ? 'tetap setiap ' + delaySeconds + ' detik' : 'acak ' + minDelay + '–' + maxDelay + ' detik';
  await chrome.storage.local.set({ [QUEUE_KEY]: queue, [STATUS_KEY]: status + ' Kontak berikutnya dijadwalkan dalam ' + delaySeconds + ' detik (' + delayDescription + ').' });

  // Chrome alarms have a 30-second minimum on current Chrome versions.
  // Use a timer in the WhatsApp tab for short delays, with an alarm as a recovery fallback.
  await chrome.alarms.create(ALARM_NAME, { delayInMinutes: Math.max(0.5, delaySeconds / 60) });
  if (queue.tabId) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: queue.tabId },
        args: [delaySeconds * 1000],
        func: delayMs => {
          setTimeout(() => {
            try { chrome.runtime.sendMessage({ type: 'PROCESS_NEXT' }); } catch (_) {}
          }, delayMs);
        }
      });
    } catch (_) {
      // The alarm remains as a fallback if the WhatsApp tab is unavailable.
    }
  }
}

function waitForTab(tabId) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const timeout = setTimeout(() => finish(new Error('Timeout menunggu WhatsApp Web selesai dimuat.')), 90000);
    function finish(error) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);
      if (error) reject(error); else resolve();
    }
    function listener(updatedTabId, changeInfo) {
      if (updatedTabId === tabId && changeInfo.status === 'complete') finish();
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then(tab => {
      if (tab.status === 'complete') finish();
    }).catch(finish);
  });
}
