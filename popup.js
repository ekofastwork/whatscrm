document.addEventListener('DOMContentLoaded', async () => {
  const importButton = document.getElementById('importContacts');
  const contactFile = document.getElementById('contactFile');
  const contactData = document.getElementById('contactData');
  const messageInput = document.getElementById('message');
  const intervalInput = document.getElementById('interval');
  const startButton = document.getElementById('startButton');
  const statusDiv = document.getElementById('status');
  const logList = document.getElementById('logList');
  const clearLogsButton = document.getElementById('clearLogs');

  function renderLogs(logs = []) {
    if (!logList) return;
    logList.replaceChildren();
    if (!logs.length) {
      const empty = document.createElement('div');
      empty.textContent = 'Belum ada aktivitas.';
      logList.appendChild(empty);
      return;
    }
    logs.slice(0, 100).forEach(log => {
      const item = document.createElement('div');
      item.className = 'log-item ' + String(log.type || '').toLowerCase();
      const time = document.createElement('small');
      time.textContent = log.time ? new Date(log.time).toLocaleString() : '';
      const message = document.createElement('div');
      message.textContent = '[' + (log.type || 'INFO') + '] ' + (log.message || '');
      item.append(time, message);
      logList.appendChild(item);
    });
  }

  async function loadLogs() {
    const data = await chrome.storage.local.get('whatscrmLogs');
    renderLogs(data.whatscrmLogs || []);
  }

  clearLogsButton?.addEventListener('click', async () => {
    await chrome.storage.local.set({ whatscrmLogs: [] });
    await loadLogs();
  });

  const exportLogsButton = document.getElementById('exportLogs');
  exportLogsButton?.addEventListener('click', async () => {
    const data = await chrome.storage.local.get('whatscrmLogs');
    const logs = Array.isArray(data.whatscrmLogs) ? data.whatscrmLogs : [];
    if (!logs.length) {
      showStatus('Belum ada log untuk diekspor.', 'error');
      return;
    }

    const csvCell = value => {
      let text = String(value ?? '');
      if (/^[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const rows = [
      ['Waktu', 'Tipe', 'Pesan'],
      ...logs.slice().reverse().map(log => [
        log.time ? new Date(log.time).toLocaleString() : '',
        log.type || 'INFO',
        log.message || ''
      ])
    ];
    const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whatscrm-log-' + new Date().toISOString().replace(/[:.]/g, '-') + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus(logs.length + ' log berhasil diekspor ke CSV.', 'success');
  });

  function showStatus(message, type = '') {
    statusDiv.textContent = message;
    statusDiv.className = type;
  }

  function renderStatus(status) {
    showStatus(status || 'Ready');
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, response => {
      if (chrome.runtime.lastError || !response?.ok) return;
      const queue = response.queue;
      startButton.textContent = queue?.running
        ? 'Stop Sending'
        : queue && queue.index < queue.contacts.length
          ? 'Lanjutkan Antrean'
          : 'Start Sending';
    });
  }

  function parseCsvLine(line) {
    const values = [];
    let value = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && line[i + 1] === '"' && quoted) {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === ',' && !quoted) {
        values.push(value.trim());
        value = '';
      } else {
        value += char;
      }
    }
    values.push(value.trim());
    return values;
  }

  function parseContacts(text) {
    const lines = text.replace(/^\\uFEFF/, '').split(/\\r?\\n/).filter(line => line.trim());
    if (!lines.length) throw new Error('File CSV kosong.');
    const first = parseCsvLine(lines[0]).map(v => v.toLowerCase());
    const hasHeader = first.some(v => ['sapaan','nama','wa','perusahaan','catatan'].includes(v));
    const rows = hasHeader ? lines.slice(1) : lines;
    const contacts = [];
    const invalid = [];
    rows.forEach((line, index) => {
      const c = parseCsvLine(line);
      if (c.length < 3 || !String(c[2] || '').trim()) {
        invalid.push(index + (hasHeader ? 2 : 1));
        return;
      }
      contacts.push({
        salutation: c[0] || '',
        name: c[1] || '',
        phone: String(c[2] || '').replace(/[\\s()-]/g, ''),
        company: c[3] || '',
        notes: c.slice(4).join(',')
      });
    });
    if (invalid.length) throw new Error('Kolom WA kosong pada baris: ' + invalid.join(', '));
    if (!contacts.length) throw new Error('Tidak ada kontak valid. Urutan: Sapaan,Nama,WA,Perusahaan,Catatan.');
    return contacts;
  }

  function readManualContacts() {
    return parseContacts(contactData.value);
  }

  function escapeCsv(value) {
    const text = String(value ?? '');
    return /[",\\r\\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  importButton?.addEventListener('click', () => contactFile?.click());
  contactFile?.addEventListener('change', async () => {
    const file = contactFile.files?.[0];
    if (!file) return;
    try {
      if (!file.name.toLowerCase().endsWith('.csv')) throw new Error('Untuk saat ini pilih file CSV. Dukungan Excel .xlsx/.xls belum ditambahkan.');
      const text = await file.text();
      const contacts = parseContacts(text);
      contactData.value = contacts.map(c => [c.salutation,c.name,c.phone,c.company,c.notes].map(escapeCsv).join(',')).join('\\n');
      showStatus(contacts.length + ' kontak berhasil diimpor.', 'success');
    } catch (error) {
      showStatus('Import gagal: ' + error.message, 'error');
    } finally {
      contactFile.value = '';
    }
  });

  startButton.addEventListener('click', async () => {
    const current = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (current?.queue?.running) {
      await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
      renderStatus('Sending stopped.');
      return;
    }

    const hasPausedQueue = current?.queue && current.queue.index < current.queue.contacts.length;
    if (hasPausedQueue) {
      startButton.disabled = true;
      chrome.runtime.sendMessage({ type: 'RESUME_QUEUE', interval: intervalInput.value }, response => {
        startButton.disabled = false;
        if (chrome.runtime.lastError || !response?.ok) {
          showStatus(response?.error || chrome.runtime.lastError?.message || 'Tidak bisa melanjutkan antrean.', 'error');
          return;
        }
        renderStatus('Melanjutkan antrean. Batas atas interval acak: ' + Math.max(5, Number(intervalInput.value) || 30) + ' detik (acak mulai 5 detik).');
      });
      return;
    }

    let contacts;
    try {
      contacts = readManualContacts();
    } catch (error) {
      showStatus(error.message, 'error');
      return;
    }
    if (!messageInput.value.trim()) {
      showStatus('Enter a message template first.', 'error');
      return;
    }

    startButton.disabled = true;
    chrome.runtime.sendMessage({
      type: 'START_QUEUE',
      contacts,
      template: messageInput.value,
      interval: intervalInput.value
    }, response => {
      startButton.disabled = false;
      if (chrome.runtime.lastError || !response?.ok) {
        showStatus(response?.error || chrome.runtime.lastError?.message || 'Could not start queue.', 'error');
        return;
      }
      renderStatus('Sending started. WhatsApp Web will open in a tab.');
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmStatus) renderStatus(changes.whatscrmStatus.newValue);
  });

  renderStatus('Ready');
  loadLogs();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmLogs) renderLogs(changes.whatscrmLogs.newValue || []);
  });
});
